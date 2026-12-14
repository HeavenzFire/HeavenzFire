import { assertSafeEndpoint } from './redaction.mjs';

const DEFAULT_OLLAMA = 'http://127.0.0.1:11434';

function createDeadline(timeoutMs, externalSignal) {
  const controller = new AbortController();
  let timer;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(new Error('REQUEST_IDLE_TIMEOUT')), timeoutMs);
  };
  const abort = () => controller.abort(externalSignal.reason || new Error('CANCELLED'));
  externalSignal?.addEventListener('abort', abort, { once: true });
  if (externalSignal?.aborted) abort(); else arm();
  return {
    signal: controller.signal,
    touch: arm,
    cleanup() {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', abort);
    }
  };
}

export class ProviderRouter {
  constructor({ fetchImpl = fetch, onState = () => {}, permissions = async () => false } = {}) {
    this.fetch = fetchImpl;
    this.onState = onState;
    this.permissions = permissions;
  }

  async health({ baseUrl = DEFAULT_OLLAMA, timeoutMs = 2000 } = {}) {
    const base = assertSafeEndpoint(baseUrl);
    const deadline = createDeadline(timeoutMs);
    try {
      const response = await this.fetch(base + '/api/tags', { signal: deadline.signal });
      if (!response.ok) return { ok: false, code: 'OLLAMA_HTTP_' + response.status };
      const body = await response.json();
      return { ok: Array.isArray(body.models), models: body.models || [], checkedAt: new Date().toISOString() };
    } catch (error) {
      return { ok: false, code: deadline.signal.aborted ? 'OLLAMA_TIMEOUT' : 'OLLAMA_UNAVAILABLE' };
    } finally {
      deadline.cleanup();
    }
  }

  async *chat({ messages, local = {}, remote = null, signal, timeoutMs = 45000 }) {
    const localBase = assertSafeEndpoint(local.baseUrl || DEFAULT_OLLAMA);
    const localModel = String(local.model || '');
    if (localModel) {
      this.onState({ route: 'LOCAL', state: 'CONNECTING' });
      const deadline = createDeadline(timeoutMs, signal);
      try {
        const response = await this.fetch(localBase + '/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: localModel, messages, stream: true }),
          signal: deadline.signal
        });
        if (!response.ok) throw new Error('LOCAL_HTTP_' + response.status);
        this.onState({ route: 'LOCAL', state: 'STREAMING' });
        yield* this.#readNdjson(response, deadline);
        this.onState({ route: 'LOCAL', state: 'READY' });
        return;
      } catch (error) {
        if (signal?.aborted) throw error;
        this.onState({ route: 'LOCAL', state: 'UNAVAILABLE', code: 'LOCAL_ROUTE_FAILED' });
      } finally {
        deadline.cleanup();
      }
    }

    if (remote?.endpoint && remote?.model && remote?.apiKey) {
      const endpoint = assertSafeEndpoint(remote.endpoint);
      const remoteOrigin = new URL(endpoint).origin;\n      if (!(await this.permissions(remoteOrigin))) {
        this.onState({ route: 'REMOTE', state: 'PERMISSION_REQUIRED' });
      } else {
        this.onState({ route: 'REMOTE', state: 'CONNECTING' });
        const deadline = createDeadline(timeoutMs, signal);
        try {
          const response = await this.fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer ' + remote.apiKey
            },
            body: JSON.stringify({ model: remote.model, messages, stream: true }),
            signal: deadline.signal
          });
          if (!response.ok) throw new Error('REMOTE_HTTP_' + response.status);
          this.onState({ route: 'REMOTE', state: 'STREAMING' });
          yield* this.#readNdjson(response, deadline);
          this.onState({ route: 'REMOTE', state: 'READY' });
          return;
        } catch (error) {
          if (signal?.aborted) throw error;
          this.onState({ route: 'REMOTE', state: 'UNAVAILABLE', code: 'REMOTE_ROUTE_FAILED' });
        } finally {
          deadline.cleanup();
        }
      }
    }
    this.onState({ route: 'OFFLINE', state: 'DEGRADED' });
    yield { type: 'offline', text: 'Inference unavailable. Local ledger and offline tools remain available.' };
  }

  async *#readNdjson(response, deadline) {
    if (!response.body?.getReader) throw new Error('STREAM_UNSUPPORTED');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (true) {
        if (deadline.signal.aborted) throw deadline.signal.reason || new Error('CANCELLED');
        deadline.touch();
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline;
        while ((newline = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (!line) continue;
          const item = JSON.parse(line);
          const text = item.message?.content ?? item.response ?? '';
          if (text) yield { type: 'delta', text };
          if (item.done) return;
        }
      }
      if (buffer.trim()) {
        const item = JSON.parse(buffer);
        const text = item.message?.content ?? item.response ?? '';
        if (text) yield { type: 'delta', text };
      }
    } finally {
      try { await reader.cancel(); } catch {}
    }
  }
}

export { DEFAULT_OLLAMA };
