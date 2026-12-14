export function normalizeMessage(input, provider = 'unknown') {
  const roleMap = { assistant: 'assistant', user: 'user', system: 'system', tool: 'tool' };
  const role = roleMap[input?.role] || 'assistant';
  const content = typeof input?.content === 'string' ? input.content : '';
  return {
    id: String(input?.id || crypto.randomUUID()),
    role,
    content,
    provider,
    createdAt: input?.createdAt || new Date().toISOString(),
    toolCall: input?.toolCall || null,
    status: input?.status || 'complete'
  };
}

export function normalizeStreamChunk(chunk, requestId) {
  if (!chunk || typeof chunk !== 'object') throw new TypeError('INVALID_STREAM_CHUNK');
  if (chunk.type === 'delta' && typeof chunk.text === 'string') return { type: 'CHAT_DELTA', requestId, text: chunk.text };
  if (chunk.type === 'offline') return { type: 'CHAT_ERROR', requestId, code: 'OFFLINE_DEGRADED', recoverable: true, message: chunk.text };
  if (chunk.type === 'done') return { type: 'CHAT_DONE', requestId };
  throw new TypeError('UNSUPPORTED_STREAM_CHUNK');
}
