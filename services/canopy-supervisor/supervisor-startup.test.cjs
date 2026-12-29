'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { check, waitForHealthy } = require('./healthcheck.cjs');
test('healthcheck accepts healthy supervisor JSON over loopback HTTP', async () => {
  const result = await check('http://127.0.0.1:18994/health', async () => ({ ok: true, json: async () => ({ ok: true, healthy: true, service: 'guardian-test' }) }));
  assert.deepEqual(result, { ok: true, service: 'guardian-test' });
});
test('healthcheck wait mode retries startup until healthy', async () => {
  let attempts = 0;
  const result = await waitForHealthy('http://127.0.0.1/health', { waitMs: 1500, fetchImpl: async () => ({ ok: true, json: async () => (++attempts < 3 ? ({ ok: true, healthy: false }) : ({ ok: true, healthy: true })) }) });
  assert.equal(result.ok, true);
  assert.equal(attempts, 3);
});
test('healthcheck rejects remote, credentialed, query-bearing, and unhealthy targets', async () => {
  for (const url of ['https://example.com/health', 'http://example.com/health', 'http://user:pass@127.0.0.1/health', 'http://127.0.0.1/health?token=x']) {
    await assert.rejects(check(url, async () => ({ ok: true, json: async () => ({ ok: true, healthy: true }) })), /health_target/);
  }
  await assert.rejects(check('http://127.0.0.1/health', async () => ({ ok: true, json: async () => ({ ok: true, healthy: false }) })), /supervisor_unhealthy/);
  await assert.rejects(check('http://127.0.0.1/health', async () => ({ ok: false, status: 503 })), /health_http_503/);
});
test('Linux launcher rejects unsafe state namespaces before starting services', () => {
  const result = spawnSync('bash', [path.join(__dirname, 'start-canopy-stack.sh')], { env: { ...process.env, HF_CANOPY_NAMESPACE: '../escape' }, encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /invalid_state_namespace/);
});
test('Linux startup and systemd unit enforce namespace, restart limits, and no embedded secrets', () => {
  const script = fs.readFileSync(path.join(__dirname, 'start-canopy-stack.sh'), 'utf8');
  const unit = fs.readFileSync(path.join(__dirname, 'systemd', 'heavenzfire-guardian.service'), 'utf8');
  assert.match(script, /HF_CANOPY_NAMESPACE/);
  assert.match(script, /invalid_state_namespace/);
  assert.match(script, /HF_CANOPY_STATE_DIR/);
  assert.match(script, /guardian\\.cjs.*--serve/);
  assert.match(unit, /Restart=on-failure/);
  assert.match(unit, /RestartSec=2s/);
  assert.match(unit, /StartLimitBurst=8/);
  assert.match(unit, /NoNewPrivileges=true/);
  assert.match(unit, /UMask=0077/);
  assert.match(unit, /healthcheck\\.cjs --wait/);
  assert.doesNotMatch(unit, /Environment=.*(TOKEN|SECRET|KEY)=/i);
});
test('Windows Scheduled Task persists a validated namespace into its launcher action', t => {
  const launcherPath = path.join(__dirname, 'start-canopy-stack.ps1');
  const taskPath = path.join(__dirname, 'install-canopy-task.ps1');
  if (!fs.existsSync(launcherPath) || !fs.existsSync(taskPath)) return t.skip('Windows source files are not mounted in this sandbox');
  const launcher = fs.readFileSync(launcherPath, 'utf8');
  const task = fs.readFileSync(taskPath, 'utf8');
  assert.match(launcher, /param\\(\\[string\\]\\$Namespace/);
  assert.match(launcher, /invalid_state_namespace/);
  assert.match(task, /param\\(\\[string\\]\\$Namespace/);
  assert.match(task, /invalid_state_namespace/);
  assert.match(task, /-Namespace "' \\+ \\$Namespace \\+ '"/);
});
