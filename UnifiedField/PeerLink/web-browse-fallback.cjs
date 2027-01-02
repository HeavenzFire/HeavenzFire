'use strict';

const crypto = require('node:crypto');

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function stableJSON(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value) : 'null';
  if (Array.isArray(value)) return '[' + value.map(stableJSON).join(',') + ']';
  if (!value || typeof value !== 'object') return JSON.stringify(String(value));
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableJSON(value[key])).join(',') + '}';
}

function safeErrorCode(error) {
  const code = error && typeof error.code === 'string' ? error.code : '';
  return /^[A-Z0-9_]{1,64}$/.test(code) ? code : (error && error.name === 'AbortError' ? 'CANCELLED' : 'INTERNAL_TOOL_ERROR');
}

async function runFallbacks(options = {}) {
  const args = options.args || {};
  const query = String(options.query || '').trim();
  const originalUrl = String(options.originalUrl || '');
  const target = options.target;
  const maxChars = Math.max(1000, Math.min(30000, Number(options.maxChars) || 30000));
  const traceId = String(options.traceId || sha256(Date.now() + '|' + originalUrl).slice(0, 24));
  const inputHash = String(options.inputHash || sha256(stableJSON({ url: args.url || null, query: args.query || null })));
  const callTool = options.callTool;
  const appendLedger = options.appendLedger;
  const allowedFrameHost = typeof options.allowedFrameHost === 'function' ? options.allowedFrameHost : () => false;
  if (typeof callTool !== 'function') throw Object.assign(new Error('internal_tool_dispatch_unavailable'), { code: 'INTERNAL_TOOL_UNAVAILABLE' });
  if (typeof appendLedger !== 'function') throw Object.assign(new Error('persistent_integrity_ledger_unavailable'), { code: 'LEDGER_UNAVAILABLE' });

  let internalSequence = 0;
  async function internalCall(toolName, toolArgs) {
    internalSequence++;
    const sequence = typeof options.nextSequence === 'function' ? options.nextSequence() : internalSequence;
    const toolInputHash = sha256(stableJSON(toolArgs));
    const startedAt = new Date().toISOString();
    const startedMs = Date.now();
    const base = { schema: 'heavenzfire.internal-tool-call.v1', trace_id: traceId, parent_tool: 'web_browse',
      tool_name: toolName, input_hash: toolInputHash, browse_input_hash: inputHash, started_at: startedAt };
    try {
      await appendLedger('mcp.internal_tool.started', { ...base, sequence });
    } catch (error) {
      throw Object.assign(new Error('internal_tool_start_ledger_failed'), { code: 'LEDGER_APPEND_FAILED', cause: error });
    }

    let result;
    try {
      result = await callTool(toolName, toolArgs);
    } catch (error) {
      const failedAt = new Date().toISOString();
      try {
        await appendLedger('mcp.internal_tool.failed', { ...base, sequence: typeof options.nextSequence === 'function' ? options.nextSequence() : ++internalSequence, finished_at: failedAt,
          duration_ms: Date.now() - startedMs, error_code: safeErrorCode(error),
          error_hash: sha256(String(error && error.message || error)) });
      } catch (ledgerError) {
        throw Object.assign(new Error('internal_tool_failure_ledger_failed'), { code: 'LEDGER_APPEND_FAILED', cause: ledgerError });
      }
      throw error;
    }

    try {
      await appendLedger('mcp.internal_tool.completed', { ...base, sequence: typeof options.nextSequence === 'function' ? options.nextSequence() : ++internalSequence, finished_at: new Date().toISOString(),
        duration_ms: Date.now() - startedMs, outcome: 'returned',
        output_hash: sha256(stableJSON(result)) });
    } catch (error) {
      throw Object.assign(new Error('internal_tool_completion_ledger_failed'), { code: 'LEDGER_APPEND_FAILED', cause: error });
    }
    return result;
  }

  let fetchErrorText = '';
  try {
    const fetched = await internalCall('web_fetch', { url: originalUrl, max_chars: maxChars });
    const status = Number.isInteger(fetched && fetched.status) ? fetched.status : null;
    if (fetched && typeof fetched.text === 'string' && fetched.text.trim() && (status === null || (status >= 200 && status < 400))) {
      const links = (Array.isArray(fetched.links) ? fetched.links : []).map(link =>
        typeof link === 'string' ? { title: link, url: link } : link)
        .filter(link => link && typeof link.url === 'string' && /^https?:\/\//i.test(link.url)).slice(0, 100);
      let fetchedUrl = originalUrl;
      try { fetchedUrl = new URL(fetched.url || originalUrl).toString(); } catch {}
      let iframeUrl = null;
      try {
        const u = new URL(fetchedUrl);
        if (u.protocol === 'https:' && allowedFrameHost(u.hostname)) iframeUrl = fetchedUrl;
      } catch {}
      return { ok: true, title: fetched.title || new URL(fetchedUrl).hostname, url: fetchedUrl, status,
        text: fetched.text.slice(0, maxChars), links, source: 'web_fetch_fallback',
        fallback_used: true, primary_error: options.primaryError || null,
        robots_checked: fetched.robots_checked === true, iframe_url: iframeUrl,
        trace_id: traceId, internal_calls: internalSequence };
    }
    throw Object.assign(new Error(status !== null && status >= 400 ? 'web_fetch_http_' + status : 'web_fetch_fallback_returned_no_text'),
      { code: status !== null && status >= 400 ? 'FETCH_HTTP_ERROR' : 'FETCH_NO_TEXT' });
  } catch (error) {
    if (error && error.code === 'LEDGER_APPEND_FAILED') throw error;
    fetchErrorText = String(error && error.message || error).slice(0, 300);
  }

  const pageRequest = Boolean(args.url) || /^([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(query);
  let searchErrorText = pageRequest ? 'search_fallback_not_applicable_to_explicit_page_url' : '';
  if (!pageRequest) {
    try {
      const searched = await internalCall('web_search', { query, max_results: 10 });
      const results = Array.isArray(searched && searched.results) ? searched.results : [];
      const readable = results.map(item => [item.title, item.snippet, item.url].filter(Boolean).join('\n'))
        .join('\n\n').slice(0, maxChars);
      if (!readable) throw Object.assign(new Error('web_search_fallback_returned_no_results'), { code: 'SEARCH_NO_RESULTS' });
      return { ok: true, title: 'Search results for ' + query, url: originalUrl, status: null, text: readable,
        links: results.map(item => ({ title: item.title || item.url, url: item.url }))
          .filter(item => item.url && /^https?:\/\//i.test(item.url)).slice(0, 100),
        source: 'web_search_fallback', fallback_used: true, primary_error: options.primaryError || null,
        fetch_fallback_error: fetchErrorText, robots_checked: false, iframe_url: null,
        trace_id: traceId, internal_calls: internalSequence };
    } catch (error) {
      if (error && error.code === 'LEDGER_APPEND_FAILED') throw error;
      searchErrorText = String(error && error.message || error).slice(0, 300);
    }
  }

  if (target && target.protocol === 'https:' && allowedFrameHost(target.hostname)) {
    return { ok: false, title: target.hostname + ' (embedded view only)', url: originalUrl,
      text: 'Readable page text could not be retrieved. The allowlisted embedded view is available, but page content verification failed.',
      links: [], source: 'allowlisted_iframe_fallback', error_code: 'PAGE_TEXT_UNAVAILABLE',
      fallback_used: true, primary_error: options.primaryError || null, fetch_fallback_error: fetchErrorText,
      search_fallback_error: searchErrorText, iframe_url: originalUrl, trace_id: traceId, internal_calls: internalSequence };
  }

  return { ok: false, title: 'Page unavailable', url: originalUrl,
    text: 'Unable to retrieve readable page content. Server fetch: ' + String(options.primaryError || 'unknown') +
      '. web_fetch fallback: ' + fetchErrorText + '. web_search fallback: ' + searchErrorText,
    links: [], source: 'error', error_code: pageRequest ? 'PAGE_FETCH_FAILED' : 'SEARCH_FAILED',
    fallback_used: true, primary_error: options.primaryError || null, fetch_fallback_error: fetchErrorText,
    search_fallback_error: searchErrorText, iframe_url: null, trace_id: traceId, internal_calls: internalSequence };
}

module.exports = { runFallbacks, stableJSON, sha256 };
