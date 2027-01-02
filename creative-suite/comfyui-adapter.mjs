/**
 * Private ComfyUI adapter. Workflow builders are trusted server-side code;
 * callers can select only the operation, never submit a ComfyUI graph.
 * Completion is driven by ComfyUI WebSocket events, with no polling/timeout.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';

function loopbackBase(value) {
  const url = new URL(value);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      url.username || url.password || url.search || url.hash) {
    throw new TypeError('ComfyUI must be an HTTP loopback endpoint');
  }
  return url.origin;
}

async function eventText(data) {
  if (typeof data === 'string') return data;
  if (data && typeof data.text === 'function') return await data.text();
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);
  if (ArrayBuffer.isView(data)) return new TextDecoder().decode(data);
  throw new TypeError('Unsupported ComfyUI WebSocket payload');
}

export function createComfyUIAdapter({
  baseUrl = 'http://127.0.0.1:8188',
  assetsRoot,
  workflowBuilders,
  WebSocketImpl = globalThis.WebSocket,
  fetchImpl = globalThis.fetch
}) {
  const base = loopbackBase(baseUrl);
  if (!assetsRoot || !workflowBuilders || typeof WebSocketImpl !== 'function' ||
      typeof fetchImpl !== 'function') {
    throw new TypeError('assetsRoot, fixed workflowBuilders, WebSocket and fetch are required');
  }

  return {
    backend: 'COMFYUI_EVENT_DRIVEN',
    async execute({ jobId, operation, prompt, parameters }) {
      const builder = workflowBuilders[operation];
      if (typeof builder !== 'function') throw new Error('No trusted workflow is installed for operation');
      const spec = await builder({ prompt, parameters });
      if (!spec || !spec.workflow || typeof spec.workflow !== 'object' ||
          typeof spec.outputNodeId !== 'string' || !/^[0-9]+$/.test(spec.outputNodeId) ||
          typeof spec.mediaType !== 'string' || !Number.isInteger(spec.maxBytes) ||
          spec.maxBytes < 1 || spec.maxBytes > 128 * 1024 * 1024) {
        throw new Error('Trusted workflow builder returned an invalid specification');
      }

      const root = await realpath(assetsRoot);
      const clientId = randomUUID();
      const wsUrl = base.replace(/^http:/, 'ws:') + '/ws?clientId=' + encodeURIComponent(clientId);
      const socket = new WebSocketImpl(wsUrl);

      return await new Promise((resolve, reject) => {
        let promptId = null;
        let settled = false;
        const finish = (error, result) => {
          if (settled) return;
          settled = true;
          try { socket.close(); } catch {}
          if (error) reject(error); else resolve(result);
        };

        socket.addEventListener('error', () => finish(new Error('ComfyUI WebSocket failed')));
        socket.addEventListener('close', () => {
          if (!settled) finish(new Error('ComfyUI WebSocket closed before execution completed'));
        });
        socket.addEventListener('open', async () => {
          try {
            const response = await fetchImpl(base + '/prompt', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ prompt: spec.workflow, client_id: clientId })
            });
            if (!response.ok) throw new Error('ComfyUI rejected prompt: HTTP ' + response.status);
            const body = await response.json();
            if (typeof body.prompt_id !== 'string' || !body.prompt_id) {
              throw new Error('ComfyUI did not return a prompt id');
            }
            promptId = body.prompt_id;
          } catch (error) { finish(error); }
        });

        socket.addEventListener('message', async event => {
          if (settled) return;
          try {
            const message = JSON.parse(await eventText(event.data));
            const data = message.data ?? {};
            if (data.prompt_id && promptId && data.prompt_id !== promptId) return;
            if (message.type === 'execution_error' || message.type === 'execution_interrupted') {
              finish(new Error('ComfyUI execution failed: ' +
                String(data.exception_message ?? message.type).slice(0, 1024)));
              return;
            }
            if (message.type !== 'executing' || data.node !== null || !promptId ||
                data.prompt_id !== promptId) return;

            const historyResponse = await fetchImpl(base + '/history/' + encodeURIComponent(promptId));
            if (!historyResponse.ok) throw new Error('ComfyUI history lookup failed: HTTP ' + historyResponse.status);
            const history = await historyResponse.json();
            const record = history[promptId];
            const outputs = record?.outputs?.[spec.outputNodeId];
            const item = outputs?.images?.[0] ?? outputs?.gifs?.[0] ?? outputs?.files?.[0];
            if (!item || typeof item.filename !== 'string') {
              throw new Error('Expected output is missing from completed ComfyUI history');
            }
            const view = new URL(base + '/view');
            view.searchParams.set('filename', item.filename);
            view.searchParams.set('subfolder', item.subfolder ?? '');
            view.searchParams.set('type', item.type ?? 'output');
            const assetResponse = await fetchImpl(view);
            if (!assetResponse.ok) throw new Error('ComfyUI output fetch failed: HTTP ' + assetResponse.status);
            const bytes = Buffer.from(await assetResponse.arrayBuffer());
            if (!bytes.length || bytes.length > spec.maxBytes) throw new Error('ComfyUI output violates byte limit');

            const extension = spec.extension;
            if (!['.png', '.webp', '.mp4'].includes(extension)) throw new Error('Output extension is not allowlisted');
            const filename = randomUUID() + extension;
            const outputPath = path.join(root, filename);
            await writeFile(outputPath, bytes, { flag: 'wx' });
            finish(null, {
              outputPath, mediaType: spec.mediaType, model: spec.model ?? null,
              workflowId: spec.workflowId ?? null, providerPromptId: promptId
            });
          } catch (error) { finish(error); }
        });
      });
    }
  };
}
