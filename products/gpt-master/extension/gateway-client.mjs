const EXPECTED_ORIGIN = 'http://127.0.0.1:11800';
const MAX_PROMPT_CHARS = 24000;

export function normalizeGatewayBase(value = EXPECTED_ORIGIN) {
  let url;
  try { url = new URL(value); } catch { throw new Error('gateway_url_invalid'); }
  if (url.origin !== EXPECTED_ORIGIN || url.pathname !== '/' || url.username ||
      url.password || url.search || url.hash) {
    throw new Error('gateway_must_be_exact_loopback_11800');
  }
  return url.origin;
}

export function parseModels(payload) {
  const rows = payload && payload.data;
  if (!Array.isArray(rows)) throw new Error('gateway_model_list_invalid');
  const seen = new Set();
  return rows.filter(row => {
    if (!row || typeof row.id !== 'string' || !row.id.trim() || seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  }).map(row => ({
    id: row.id,
    provider: typeof row.provider === 'string' ? row.provider : 'unknown',
    owned_by: typeof row.owned_by === 'string' ? row.owned_by : 'unknown'
  }));
}

export function createGatewayClient({ token, fetchImpl = fetch, baseUrl = EXPECTED_ORIGIN } = {}) {
  const base = normalizeGatewayBase(baseUrl);
  if (typeof token !== 'string' || token.length < 32 || token.length > 512) {
    throw new Error('gateway_token_invalid');
  }
  if (typeof fetchImpl !== 'function') throw new TypeError('fetch_implementation_required');

  async function request(path, init = {}) {
    const response = await fetchImpl(new URL(path, base), {
      ...init,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      headers: {
        accept: 'application/json',
        authorization: 'Bearer ' + token,
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...(init.headers || {})
      }
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const code = body && body.error && body.error.code;
      throw new Error(typeof code === 'string' ? code : 'gateway_http_' + response.status);
    }
    return body;
  }

  return Object.freeze({
    async health() {
      const body = await request('/health');
      if (body.service !== 'heavenzfire-ai-gateway' ||
          !body.security || body.security.auth_required !== true ||
          body.security.authenticated !== true) {
        throw new Error('gateway_authenticated_handshake_required');
      }
      return body;
    },
    async models() {
      return parseModels(await request('/v1/models'));
    },
    async chat({ model, messages, temperature = 0.2, max_tokens = 1024 } = {}) {
      if (typeof model !== 'string' || !model.trim()) throw new Error('model_required');
      if (!Array.isArray(messages) || !messages.length ||
          messages.some(item => !item || !['system', 'user', 'assistant'].includes(item.role) ||
            typeof item.content !== 'string' || item.content.length > MAX_PROMPT_CHARS)) {
        throw new Error('messages_invalid');
      }
      const payload = await request('/v1/chat/completions', {
        method: 'POST',
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          temperature: Math.max(0, Math.min(2, Number(temperature) || 0)),
          max_tokens: Math.max(1, Math.min(8192, Math.floor(Number(max_tokens) || 1024)))
        })
      });
      const content = payload && payload.choices && payload.choices[0] &&
        payload.choices[0].message && payload.choices[0].message.content;
      if (typeof content !== 'string') throw new Error('gateway_chat_response_invalid');
      return { content, model: payload.model || model, usage: payload.usage || null };
    }
  });
}
