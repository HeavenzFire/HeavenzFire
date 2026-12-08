'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('./gtie-server.cjs');
const { createEngine } = require('./gtie-engine.cjs');
const { createAuditLedger } = require('./gtie-audit.cjs');

async function withServer(options, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtie-server-'));
  const audit = createAuditLedger(path.join(dir, 'audit.jsonl'));
  const server = createServer({ audit, maxBodyBytes: 2048, ...options });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try { await fn(base, audit); }
  finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
test('server exposes health and topology on an ephemeral loopback port', async () => {
  await withServer({ engine: createEngine({ model: 'test-model' }) }, async base => {
    const health = await fetch(base + '/health').then(r => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.inference.limit, 1);
    assert.equal(health.topologyNodes, 16);
    const topology = await fetch(base + '/topology').then(r => r.json());
    assert.equal(topology.nodes.length, 16);
  });
});
test('route endpoint validates input and appends audit evidence', async () => {
  await withServer({}, async (base, audit) => {
    const bad = await fetch(base + '/route', { method: 'POST', headers: {'content-type':'application/json'}, body: '{"task":""}' });
    assert.equal(bad.status, 400);
    const good = await fetch(base + '/route', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({task:'server route test'}) });
    const result = await good.json();
    assert.equal(good.status, 200);
    assert.match(result.lane, /^lane-\d{2}$/);
    assert.equal(audit.verify().count, 1);
    const malformed = await fetch(base + '/route', { method: 'POST', body: '{"task":' });
    assert.equal(malformed.status, 400);
    const missing = await fetch(base + '/missing');
    assert.equal(missing.status, 404);
  });
});
test('server rejects oversized request bodies', async () => {
  await withServer({}, async base => {
    const response = await fetch(base + '/route', { method: 'POST', body: JSON.stringify({task:'x'.repeat(3000)}) });
    assert.equal(response.status, 413);
    assert.equal((await response.json()).error, 'body_too_large');
  });
});
test('inference validates fields and enforces a single in-flight request', async () => {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const engine = {
    version: 'test', model: 'test-model', topology: () => Array.from({length:16}, (_,i)=>({id:'lane-'+String(i+1).padStart(2,'0')})),
    route: createEngine().route,
    infer: async input => {
      calls++;
      await wait;
      const route = createEngine().route(input.prompt);
      return { ok:true, provider:'ollama-local', model:'test-model', lane:route.lane, route, response:'PASS' };
    }
  };
  await withServer({ engine }, async base => {
    const invalid = await fetch(base + '/infer', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({prompt:'x', model:'bad model'}) });
    assert.equal(invalid.status, 400);
    const first = fetch(base + '/infer', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({prompt:'first'}) });
    await new Promise(resolve => setTimeout(resolve, 30));
    const second = await fetch(base + '/infer', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({prompt:'second'}) });
    assert.equal(second.status, 503);
    assert.equal((await second.json()).error, 'inference_busy');
    release();
    const firstResponse = await first;
    assert.equal(firstResponse.status, 200);
    assert.equal(calls, 1);
  });
});
