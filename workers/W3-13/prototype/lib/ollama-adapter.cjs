'use strict';
class OllamaAdapter {
  constructor({ baseUrl = 'http://127.0.0.1:11434', timeoutMs = 30000, fetchImpl = fetch } = {}) {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)) throw new Error('Ollama endpoint must be loopback HTTP');
    this.baseUrl = parsed.origin; this.timeoutMs = timeoutMs; this.fetch = fetchImpl;
  }
  async request(path, body) {
    const response = await this.fetch(`${this.baseUrl}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? { accept: 'application/json' } : { 'content-type': 'application/json', accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(this.timeoutMs)
    });
    const text = await response.text(); let data;
    try { data = text ? JSON.parse(text) : {}; } catch { throw new Error(`ollama_invalid_json_http_${response.status}`); }
    if (!response.ok) throw new Error(`ollama_http_${response.status}: ${String(data.error || 'request failed').slice(0,240)}`);
    return data;
  }
  listModels() { return this.request('/api/tags'); }
  async chat({ model, messages, options = {} }) {
    if (!model || !Array.isArray(messages) || !messages.length) throw new TypeError('model and non-empty messages are required');
    const result = await this.request('/api/chat', { model, messages, options, stream: false });
    if (!result.message || typeof result.message.content !== 'string') throw new Error('ollama_chat_response_invalid');
    return { model: result.model || model, content: result.message.content, done: result.done === true,
      metrics: { total_duration: result.total_duration ?? null, prompt_eval_count: result.prompt_eval_count ?? null, eval_count: result.eval_count ?? null } };
  }
  async embed({ model, input }) {
    if (!model || !(typeof input === 'string' || (Array.isArray(input) && input.length && input.every(x => typeof x === 'string')))) throw new TypeError('model and string input (or non-empty string array) are required');
    const result = await this.request('/api/embed', { model, input });
    if (!Array.isArray(result.embeddings) || !result.embeddings.every(v => Array.isArray(v) && v.length && v.every(Number.isFinite))) throw new Error('ollama_embedding_response_invalid');
    return result.embeddings;
  }
}
module.exports = { OllamaAdapter };
