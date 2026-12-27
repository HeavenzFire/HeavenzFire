'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGitHubPrMonitorHandler } = require('./github-pr-monitor.cjs');

function fixtureResponses({ newReview = false, status = 200 } = {}) {
  return [
    { number: 168, state: 'open', draft: true, merged: false, updated_at: '2026-12-03T18:00:00Z', head: { sha: 'a'.repeat(40) }, base: { sha: 'b'.repeat(40) } },
    [{ id: 1, user: { login: 'reviewer' }, state: 'COMMENTED', submitted_at: '2026-12-03T17:00:00Z', commit_id: 'a'.repeat(40) },
      ...(newReview ? [{ id: 2, user: { login: 'reviewer2' }, state: 'CHANGES_REQUESTED', submitted_at: '2026-12-03T18:10:00Z', commit_id: 'a'.repeat(40) }] : [])],
    [{ id: 10, user: { login: 'maintainer' }, created_at: '2026-12-03T17:10:00Z', updated_at: '2026-12-03T17:10:00Z', body: 'Do not retain comment bodies.' }],
    { workflow_runs: [{ id: 100, name: 'Tasker checks', status: 'completed', conclusion: 'success', updated_at: '2026-12-03T17:30:00Z' }] }
  ].map(value => ({ ok: status === 200, status, json: async () => value }));
}

test('GitHub PR handler establishes a metadata-only baseline with GET requests', async () => {
  const calls = [];
  const responses = fixtureResponses();
  const handler = createGitHubPrMonitorHandler({
    token: 'fixture-token-never-return-this',
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      return responses[calls.length - 1];
    }
  });
  const result = await handler({ repository: 'HeavenzFire/HeavenzFire', pullNumber: 168 });
  assert.equal(calls.length, 4);
  assert.ok(calls.every(call => call.options.method === 'GET' && call.options.redirect === 'error'));
  assert.ok(calls.every(call => call.options.headers.authorization === 'Bearer fixture-token-never-return-this'));
  assert.equal(result.baselineEstablished, true);
  assert.equal(result.changed, false);
  assert.equal(result.reviews.length, 1);
  assert.equal(result.comments[0].id, 10);
  assert.equal(Object.hasOwn(result.comments[0], 'body'), false);
  assert.equal(JSON.stringify(result).includes('fixture-token-never-return-this'), false);
});

test('GitHub PR handler suppresses unchanged snapshots and detects new review activity', async () => {
  const baseResponses = fixtureResponses();
  const first = createGitHubPrMonitorHandler({ token: '', fetchImpl: async () => baseResponses.shift() });
  const baseline = await first({ repository: 'HeavenzFire/HeavenzFire', pullNumber: 168 });

  const sameResponses = fixtureResponses();
  const same = createGitHubPrMonitorHandler({ token: '', fetchImpl: async () => sameResponses.shift() });
  const unchanged = await same({ repository: 'HeavenzFire/HeavenzFire', pullNumber: 168 }, { previousResult: baseline });
  assert.equal(unchanged.changed, false);

  const changedResponses = fixtureResponses({ newReview: true });
  const changed = createGitHubPrMonitorHandler({ token: '', fetchImpl: async () => changedResponses.shift() });
  const update = await changed({ repository: 'HeavenzFire/HeavenzFire', pullNumber: 168 }, { previousResult: baseline });
  assert.equal(update.changed, true);
  assert.equal(update.reviews.length, 2);
});

test('GitHub PR handler rejects malformed targets before network access', async () => {
  let calls = 0;
  const handler = createGitHubPrMonitorHandler({ fetchImpl: async () => { calls += 1; } });
  await assert.rejects(handler({ repository: 'https://evil.example/owner/repo', pullNumber: 1 }), /repository_must_be_owner_slash_name/);
  await assert.rejects(handler({ repository: 'owner/repo', pullNumber: 0 }), /pullNumber_must_be_positive_integer/);
  assert.equal(calls, 0);
});

test('GitHub API failures are reported without leaking authorization headers', async () => {
  const handler = createGitHubPrMonitorHandler({
    token: 'private-fixture-token',
    fetchImpl: async () => ({ ok: false, status: 403 })
  });
  await assert.rejects(handler({ repository: 'owner/repo', pullNumber: 7 }), /github_api_http_403/);
});
