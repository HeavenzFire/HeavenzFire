'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createEngine } = require('./gtie-engine.cjs');

test('local Ollama adapter sends bounded request and returns model output', async () => {
  let received = null;
  const mock = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    received = { url: req.url, body: JSON.parse(raw) };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      model: 'qwen2.5:0.5b', message: { role: 'assistant', content: 'PASS' },
      total_duration: 125000000, done_reason: 'stop'
    }));
  });
  await new Promise(resolve => mock.listen(0, '127.0.0.1', resolve));
  const port = mock.address().port;
  try {
    const engine = createEngine({ endpoint: 'http://127.0.0.1:' + port, model: 'qwen2.5:0.5b' });
    const result = await engine.infer({
      task: 'mock adapter test', prompt: 'Return exactly PASS', contextTokens: 256,
      maxTokens: 8, timeoutMs: 5000
    });
    assert.equal(received.url, '/api/chat');
    assert.equal(received.body.model, 'qwen2.5:0.5b');
    assert.equal(received.body.stream, false);
    assert.equal(received.body.keep_alive, 0);
    assert.equal(received.body.options.num_ctx, 256);
    assert.equal(received.body.options.num_predict, 8);
    assert.equal(result.ok, true);
    assert.equal(result.provider, 'ollama-local');
    assert.equal(result.response, 'PASS');
    assert.equal(result.model, 'qwen2.5:0.5b');
    assert.ok(result.route.lane.startsWith('lane-'));
  } finally {
    await new Promise(resolve => mock.close(resolve));
  }
});
