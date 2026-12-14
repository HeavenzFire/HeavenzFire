import { makeEnvelope, validateEnvelope } from '../../sophia-lilith-lovelace/src/protocol.mjs';

export function createServiceWorkerCore({ router, ledger, persona, extensionId, cryptoImpl = crypto }) {
  function reply(port, type, sessionId, payload = {}) {
    port.postMessage(makeEnvelope({
      id: cryptoImpl.randomUUID(), type, source: 'service-worker',
      target: 'sidepanel', sessionId, payload
    }));
  }

  function connect(port, sender) {
    if (port.name !== 'heavenzfire.sophia.panel.v1' ||
        sender?.id !== extensionId ||
        typeof sender?.url !== 'string' ||
        !sender.url.startsWith(`chrome-extension://${extensionId}/`)) {
      try { port.disconnect(); } catch {}
      return false;
    }

    const controllers = new Map();
    let sessionId = null;
    let ready = false;

    port.onMessage.addListener(message => {
      void (async () => {
        const valid = validateEnvelope(message);
        if (!valid.ok || message.source !== 'sidepanel' || message.target !== 'service-worker') {
          if (sessionId) reply(port, 'CHAT_ERROR', sessionId, { code: valid.code || 'INVALID_ROUTE' });
          return;
        }

        if (message.type === 'HELLO') {
          if (ready || typeof message.sessionId !== 'string' || !message.sessionId) {
            reply(port, 'CHAT_ERROR', message.sessionId || '', { code: 'HANDSHAKE_REJECTED' });
            return;
          }
          sessionId = message.sessionId;
          ready = true;
          reply(port, 'HELLO_ACK', sessionId, {
            protocol: 'heavenzfire.sophia.bus.v1',
            capabilities: ['local-chat', 'ledger', 'persona-coordination', 'cancel'],
            route: 'LOCAL_ONLY'
          });
          return;
        }

        if (!ready || message.sessionId !== sessionId) {
          if (sessionId) reply(port, 'CHAT_ERROR', sessionId, { code: 'SESSION_NOT_READY' });
          return;
        }

        if (message.type === 'CANCEL') {
          controllers.get(message.payload?.requestId)?.abort(new Error('CANCELLED_BY_USER'));
          return;
        }

        if (message.type !== 'CHAT_SEND') {
          reply(port, 'CHAT_ERROR', sessionId, { code: 'UNSUPPORTED_MESSAGE_TYPE' });
          return;
        }

        const text = message.payload?.text;
        const model = message.payload?.model;
        if (typeof text !== 'string' || !text.trim() || text.length > 16000 ||
            typeof model !== 'string' || !model.trim() || model.length > 128) {
          reply(port, 'CHAT_ERROR', sessionId, { requestId: message.id, code: 'INVALID_CHAT_INPUT' });
          return;
        }

        const lease = persona.acquire({ persona: 'sophia', taskHash: message.id });
        if (!lease.granted) {
          reply(port, 'CHAT_ERROR', sessionId, { requestId: message.id, code: lease.code });
          return;
        }

        const controller = new AbortController();
        controllers.set(message.id, controller);
        let answer = '';
        try {
          await ledger.append({
            schema: 'heavenzfire.ledger.event.v1',
            eventId: cryptoImpl.randomUUID(), at: new Date().toISOString(),
            sessionId, actor: 'user', kind: 'message',
            payload: { text }, provenance: { provider: 'sidepanel', source: 'user' },
            privacy: { redacted: true, retention: 'local-until-user-deletes' }
          });

          for await (const chunk of router.chat({
            messages: [{ role: 'user', content: text }],
            local: { model }, signal: controller.signal
          })) {
            if (chunk.type === 'delta') {
              answer += chunk.text;
              reply(port, 'CHAT_DELTA', sessionId, { requestId: message.id, text: chunk.text });
            } else if (chunk.type === 'offline') {
              reply(port, 'CHAT_ERROR', sessionId, {
                requestId: message.id, code: 'OFFLINE_DEGRADED', message: chunk.text
              });
            }
          }

          if (answer) {
            await ledger.append({
              schema: 'heavenzfire.ledger.event.v1',
              eventId: cryptoImpl.randomUUID(), at: new Date().toISOString(),
              sessionId, actor: 'sophia', kind: 'message',
              payload: { text: answer }, provenance: { provider: 'ollama', model, source: 'local' },
              privacy: { redacted: true, retention: 'local-until-user-deletes' }
            });
          }
          reply(port, 'CHAT_DONE', sessionId, { requestId: message.id, chars: answer.length });
        } catch {
          reply(port, 'CHAT_ERROR', sessionId, {
            requestId: message.id,
            code: controller.signal.aborted ? 'CANCELLED' : 'CHAT_EXECUTION_FAILED'
          });
        } finally {
          controllers.delete(message.id);
          persona.release({ persona: 'sophia', sequence: lease.lease.sequence });
        }
      })();
    });

    port.onDisconnect.addListener(() => {
      for (const controller of controllers.values()) controller.abort(new Error('PORT_DISCONNECTED'));
      controllers.clear();
    });
    return true;
  }

  return { connect };
}
