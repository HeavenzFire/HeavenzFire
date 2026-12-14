const test = require('node:test');
const assert = require('node:assert/strict');
const { probe, run, DEFAULT_TARGETS } = require('./poller.cjs');

test('poller targets the four configured loopback services with GET only', async () => {
  const seen = [];
  const fetchImpl = async (url, options) => {
    seen.push({ url, method: options.method });
    return { ok: true, status: 200 };
  };
  const report = await run({ fetchImpl, writeLedger: false });
  assert.equal(report.results.length, 4);
  assert.equal(report.results.every((item) => item.ok), true);
  assert.equal(seen.every((item) => item.method === 'GET'), true);
  assert.equal(seen.every((item) => new URL(item.url).hostname === '127.0.0.1'), true);
});

test('poller records unavailable services without throwing', async () => {
  const result = await probe(DEFAULT_TARGETS[0], async () => { throw new Error('connection refused'); });
  assert.equal(result.ok, false);
  assert.match(result.error, /connection refused/);
});

test('poller refuses non-loopback targets before making a request', async () => {
  let called = false;
  await assert.rejects(
    probe({ id: 'remote', base: 'https://example.org', route: '/health' }, async () => { called = true; }),
    /egress policy denied/
  );
  assert.equal(called, false);
});
