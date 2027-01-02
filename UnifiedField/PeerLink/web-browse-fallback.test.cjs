'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runFallbacks } = require('./web-browse-fallback.cjs');

function harness(callTool) {
  const records = [];
  let sequence = 2;
  return {
    records,
    options: {
      args: { url: 'https://example.com' }, query: '', originalUrl: 'https://example.com/',
      target: new URL('https://example.com/'), maxChars: 10000, primaryError: 'primary_fetch_failed',
      traceId: 'trace-fixture-01', inputHash: 'a'.repeat(64),
      allowedFrameHost: host => /(^|\.)wikipedia\.org$/i.test(host),
      callTool,
      nextSequence: () => ++sequence,
      appendLedger: async (type, entry) => records.push({ type, entry })
    }
  };
}

test('web_fetch fallback returns readable text and independently records its internal call', async () => {
  const h = harness(async (name, args) => {
    assert.equal(name, 'web_fetch');
    assert.equal(args.url, 'https://example.com/');
    return { title: 'Example Domain', url: 'https://example.com/', status: 200,
      text: 'Example Domain readable body', links: ['https://iana.org/'] };
  });
  const result = await runFallbacks(h.options);
  assert.equal(result.ok, true);
  assert.equal(result.source, 'web_fetch_fallback');
  assert.match(result.text, /readable body/);
  assert.equal(result.links[0].url, 'https://iana.org/');
  assert.deepEqual(h.records.map(record => record.type), ['mcp.internal_tool.started','mcp.internal_tool.completed']);
  assert.deepEqual(h.records.map(record => record.entry.sequence), [3,4]);
  assert.equal(h.records[0].entry.input_hash.length, 64);
  assert.ok(!JSON.stringify(h.records).includes('https://example.com/'));
});

test('web_search fallback is used for search queries only and records its own call', async () => {
  const h = harness(async (name) => {
    if (name === 'web_fetch') throw Object.assign(new Error('fallback_fetch_failed'), { code: 'FETCH_FAILED' });
    assert.equal(name, 'web_search');
    return { results: [{ title: 'Result A', snippet: 'Useful snippet', url: 'https://example.org/a' }] };
  });
  h.options.args = { query: 'a bounded search query' };
  h.options.query = 'a bounded search query';
  h.options.originalUrl = 'https://www.bing.com/search?q=a%20bounded%20search%20query';
  h.options.target = new URL(h.options.originalUrl);
  const result = await runFallbacks(h.options);
  assert.equal(result.ok, true);
  assert.equal(result.source, 'web_search_fallback');
  assert.match(result.text, /Useful snippet/);
  assert.equal(result.links.length, 1);
  assert.deepEqual(h.records.map(record => record.type), [
    'mcp.internal_tool.started','mcp.internal_tool.failed','mcp.internal_tool.started','mcp.internal_tool.completed'
  ]);
  assert.deepEqual(h.records.map(record => record.entry.sequence), [3,4,5,6]);
});

test('explicit page URL failure never becomes a search query', async () => {
  const calls = [];
  const h = harness(async name => { calls.push(name); throw Object.assign(new Error('unreachable'), { code: 'FETCH_FAILED' }); });
  const result = await runFallbacks(h.options);
  assert.equal(result.ok, false);
  assert.equal(result.error_code, 'PAGE_FETCH_FAILED');
  assert.deepEqual(calls, ['web_fetch']);
  assert.equal(result.iframe_url, null);
});

test('allowlisted iframe-only result is explicitly not a successful text fetch', async () => {
  const h = harness(async () => { throw Object.assign(new Error('robots_unavailable'), { code: 'ROBOTS_UNAVAILABLE' }); });
  h.options.args = { url: 'https://www.wikipedia.org/' };
  h.options.originalUrl = 'https://www.wikipedia.org/';
  h.options.target = new URL(h.options.originalUrl);
  const result = await runFallbacks(h.options);
  assert.equal(result.ok, false);
  assert.equal(result.error_code, 'PAGE_TEXT_UNAVAILABLE');
  assert.equal(result.source, 'allowlisted_iframe_fallback');
  assert.equal(result.iframe_url, 'https://www.wikipedia.org/');
});

test('HTTP error pages are not treated as successful web_fetch fallback content', async () => {
  const h = harness(async () => ({ status: 404, text: 'Not found body', links: [] }));
  const result = await runFallbacks(h.options);
  assert.equal(result.ok, false);
  assert.equal(result.error_code, 'PAGE_FETCH_FAILED');
  assert.match(result.fetch_fallback_error, /web_fetch_http_404/);
});

test('ledger failure prevents an unrecorded internal tool invocation', async () => {
  let called = false;
  const h = harness(async () => { called = true; return { text: 'unrecorded' }; });
  h.options.appendLedger = async () => { throw new Error('ledger offline'); };
  await assert.rejects(() => runFallbacks(h.options), error => error.code === 'LEDGER_APPEND_FAILED');
  assert.equal(called, false);
});

test('search fallback with no results returns an explicit error, not blank success', async () => {
  const h = harness(async name => name === 'web_fetch' ? { status: 502, text: '' } : { results: [] });
  h.options.args = { query: 'no results query' };
  h.options.query = 'no results query';
  h.options.originalUrl = 'https://www.bing.com/search?q=no%20results%20query';
  h.options.target = new URL(h.options.originalUrl);
  const result = await runFallbacks(h.options);
  assert.equal(result.ok, false);
  assert.equal(result.error_code, 'SEARCH_FAILED');
  assert.match(result.text, /web_search fallback/);
});
