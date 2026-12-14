export const PROTOCOL = 'heavenzfire.sophia.bus.v1';

export const MESSAGE_TYPES = Object.freeze([
  'HELLO', 'HELLO_ACK', 'CHAT_SEND', 'CHAT_DELTA', 'CHAT_DONE',
  'CHAT_ERROR', 'TOOL_PROPOSE', 'TOOL_APPROVE', 'TOOL_RESULT',
  'CONTEXT_ATTACH', 'LEDGER_APPEND', 'VERIFY_REQUEST', 'VERIFY_RESULT',
  'PRESENCE_SET', 'CANCEL'
]);

const SOURCES = new Set([
  'sidepanel', 'service-worker', 'content-script',
  'muse-adapter', 'gpt-adapter', 'provider', 'verifier'
]);
const TARGETS = new Set([
  'sidepanel', 'service-worker', 'content-script',
  'provider', 'verifier', 'muse-adapter', 'gpt-adapter'
]);

export function validateEnvelope(message, { maxBytes = 64 * 1024 } = {}) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return { ok: false, code: 'INVALID_ENVELOPE' };
  }
  if (message.protocol !== PROTOCOL) return { ok: false, code: 'PROTOCOL_MISMATCH' };
  if (typeof message.id !== 'string' || message.id.length < 8 || message.id.length > 128) {
    return { ok: false, code: 'INVALID_ID' };
  }
  if (!MESSAGE_TYPES.includes(message.type)) return { ok: false, code: 'UNKNOWN_TYPE' };
  if (!SOURCES.has(message.source) || !TARGETS.has(message.target)) {
    return { ok: false, code: 'INVALID_ROUTE' };
  }
  if (typeof message.sessionId !== 'string' || message.sessionId.length > 128) {
    return { ok: false, code: 'INVALID_SESSION' };
  }
  if (typeof message.createdAt !== 'string' || Number.isNaN(Date.parse(message.createdAt))) {
    return { ok: false, code: 'INVALID_TIMESTAMP' };
  }
  let bytes;
  try { bytes = new TextEncoder().encode(JSON.stringify(message)).byteLength; }
  catch { return { ok: false, code: 'UNSERIALIZABLE' }; }
  if (bytes > maxBytes) return { ok: false, code: 'PAYLOAD_TOO_LARGE' };
  if (!message.payload || typeof message.payload !== 'object' || Array.isArray(message.payload)) {
    return { ok: false, code: 'INVALID_PAYLOAD' };
  }
  return { ok: true, bytes };
}

export function makeEnvelope({ id, type, source, target, sessionId, payload = {}, now = () => new Date() }) {
  const envelope = {
    protocol: PROTOCOL, id, type, source, target, sessionId,
    createdAt: now().toISOString(), payload
  };
  const result = validateEnvelope(envelope);
  if (!result.ok) throw new TypeError(result.code);
  return envelope;
}
