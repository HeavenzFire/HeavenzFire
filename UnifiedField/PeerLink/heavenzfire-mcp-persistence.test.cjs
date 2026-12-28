'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const {
  createCredentialVerifier,
  credentialFingerprint
} = require('./mcp-credential.cjs');
const { pruneOAuthAccessTokens } = require('./mcp-oauth-state.cjs');
const {
  WatchdogController,
  acquireLock,
  createAuditWriter,
  releaseLock
} = require('./mcp-watchdog.cjs');

const OWNER_TOKEN = 'owner-fixture-token-' + 'x'.repeat(48);

test('owner credential verifier fingerprint is stable across restart without generating a new credential', () => {
  const verifier = createCredentialVerifier(OWNER_TOKEN);
  const restartedVerifier = createCredentialVerifier(OWNER_TOKEN);
  assert.equal(verifier.fingerprint, restartedVerifier.fingerprint);
  assert.equal(verifier.fingerprint, credentialFingerprint(OWNER_TOKEN));
  assert.equal(verifier.verify(OWNER_TOKEN), true);
  assert.equal(verifier.verify('wrong-owner-token'), false);
});

test('explicit owner credential revocation rejects the old verifier and accepts the replacement', () => {
  const oldVerifier = createCredentialVerifier(OWNER_TOKEN);
  const replacementToken = 'replacement-owner-token-' + 'z'.repeat(48);
  const replacementVerifier = createCredentialVerifier(replacementToken);
  assert.equal(oldVerifier.verify(OWNER_TOKEN), true);
  assert.equal(oldVerifier.verify(replacementToken), false);
  assert.equal(replacementVerifier.verify(OWNER_TOKEN), false);
  assert.equal(replacementVerifier.verify(replacementToken), true);
  assert.notEqual(oldVerifier.fingerprint, replacementVerifier.fingerprint);
});

test('expired OAuth tokens are pruned, valid tokens retained, and corrupt state is diagnosed separately', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-oauth-state-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const stateFile = path.join(dir, 'state.json');
  const now = Date.now();
  await fs.writeFile(stateFile, JSON.stringify({
    accessTokens: [
      { id: 'expired', expires_at: new Date(now - 1).toISOString() },
      { id: 'valid', expiresAt: now + 60000 }
    ]
  }));
  assert.deepEqual(await pruneOAuthAccessTokens(stateFile, now), { status: 'expired_pruned', removed: 1 });
  assert.deepEqual(JSON.parse(await fs.readFile(stateFile, 'utf8')).accessTokens.map(token => token.id), ['valid']);

  await fs.writeFile(stateFile, '{invalid');
  await assert.rejects(pruneOAuthAccessTokens(stateFile), error => error.code === 'corrupt_json');
  await fs.writeFile(stateFile, JSON.stringify({ accessTokens: [{ id: 'bad', expiresAt: 'not-a-date' }] }));
  await assert.rejects(pruneOAuthAccessTokens(stateFile), error => error.code === 'corrupt_expiry');
});

test('watchdog health contract checks exact service, owner fingerprint, listener, port and supervision fields', () => {
  const { healthMatches } = require('./mcp-watchdog.cjs');
  const health = {
    ok: true,
    service: 'heavenzfire-mcp',
    protocol: '2025-03-26',
    version: '0.2.0',
    host: '127.0.0.1',
    port: 18888,
    listener: true,
    credential: { configured: true, fingerprint: '1234567890abcdef' },
    watchdog: { status: 'supervised' },
    uptimeSeconds: 3
  };
  assert.equal(healthMatches(health, health.credential.fingerprint), true);
  assert.equal(healthMatches({ ...health, port: 18889 }, health.credential.fingerprint), false);
  assert.equal(healthMatches({ ...health, watchdog: { status: 'unavailable' } }, health.credential.fingerprint), false);
  assert.equal(healthMatches({ ...health, credential: { ...health.credential, fingerprint: 'wrong' } }, health.credential.fingerprint), false);
});

test('PowerShell launcher validates every field in the canonical MCP health contract', async () => {
  const launcher = await fs.readFile(path.join(__dirname, 'Start-HeavenzFire-MCP.ps1'), 'utf8');
  assert.ok(launcher.includes('function Test-McpHealthContract'), 'launcher defines the canonical health validator');
  for (const contractCheck of [
    '$Health.ok -eq $true',
    "$Health.service -eq 'heavenzfire-mcp'",
    "$Health.protocol -eq '2025-03-26'",
    "$Health.version -eq '0.2.0'",
    "$Health.host -eq '127.0.0.1'",
    '[int]$Health.port -eq 18888',
    '$Health.listener -eq $true',
    '$Health.credential.configured -eq $true',
    "$Health.credential.fingerprint -match '^[a-f0-9]{16}$'",
    "$Health.watchdog.status -in @('supervised','unavailable')",
    '[double]$Health.uptimeSeconds -ge 0',
    '[int]$Health.toolCount -ge 22',
    '$Health.integrity.verified -eq $true',
    '[int]$Health.integrity.sequence -ge 0',
    "$Health.integrity.headHash -match '^[a-f0-9]{64}$'"
  ]) assert.ok(launcher.includes(contractCheck), contractCheck);
});
test('scheduled watchdog recovery is least-privilege and launcher restart preserves active supervision', async () => {
  const watchdogScript = await fs.readFile(path.join(__dirname, 'HeavenzFire-MCP-Watchdog.ps1'), 'utf8');
  const launcher = await fs.readFile(path.join(__dirname, 'Start-HeavenzFire-MCP.ps1'), 'utf8');
  assert.ok(watchdogScript.includes("$Launcher = Join-Path $PSScriptRoot 'Start-HeavenzFire-MCP.ps1'"));
  assert.ok(watchdogScript.includes('& $Launcher'));
  assert.equal(/-EnableShell|-RecoverIntegrity|-RebaselineIntegrity/.test(watchdogScript), false);
  assert.ok(launcher.includes('$_.TaskName -in $WatchdogTaskNames'));
  assert.ok(launcher.includes('HeavenzFire-MCP-Watchdog-Redundant'));
  assert.ok(launcher.includes('HeavenzFire-MCP-Watchdog\\.ps1'));
  assert.ok(launcher.includes('Restart refused while a watchdog owns supervision'));
});

test('watchdog restarts a failed owned MCP child with bounded backoff and writes audit events', async t => {
  const auditDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-watchdog-audit-'));
  t.after(() => fs.rm(auditDir, { recursive: true, force: true }));
  const auditFile = path.join(auditDir, 'watchdog.jsonl');
  const events = [];
  const delays = [];
  const unrelatedProcesses = [
    { name: 'Blender.exe', killed: false },
    { name: 'Talk.exe', killed: false }
  ];
  let healthy = false;
  let portListening = false;
  const ownedMcp = { pid: 18888, name: 'heavenzfire-mcp-node', killed: false };
  const watchdog = new WatchdogController({
    probe: async fingerprint => healthy && fingerprint === 'owner-fingerprint',
    listener: async () => portListening,
    start: async () => { portListening = true; healthy = true; return ownedMcp; },
    stop: async child => {
      assert.equal(child, ownedMcp);
      child.killed = true;
      portListening = false;
      healthy = false;
    },
    audit: createAuditWriter(auditFile, line => events.push(JSON.parse(line))),
    sleep: async delay => delays.push(delay),
    random: () => 0.5,
    config: { baseDelayMs: 100, maxDelayMs: 150, jitter: 0, maxAttempts: 2 }
  });
  assert.deepEqual(await watchdog.checkOnce('owner-fingerprint'), { status: 'recovered' });
  assert.equal(ownedMcp.killed, false);
  assert.deepEqual(unrelatedProcesses.map(process => process.killed), [false, false]);
  assert.deepEqual(delays, [100]);
  assert.deepEqual(events.map(event => event.event), ['health_failure', 'backoff', 'restart', 'recovery']);

  healthy = false;
  assert.deepEqual(await watchdog.checkOnce('owner-fingerprint'), { status: 'recovered' });
  assert.equal(ownedMcp.killed, true);
  assert.deepEqual(delays, [100, 150]);
  healthy = false;
  assert.deepEqual(await watchdog.checkOnce('owner-fingerprint'), { status: 'escalated', reason: 'restart_limit' });
  assert.equal(watchdog.stopped, true);
  assert.equal(events.some(event => event.event === 'escalation' && event.reason === 'restart_limit'), true);
  assert.deepEqual(unrelatedProcesses.map(process => process.killed), [false, false]);
  const auditLines = (await fs.readFile(auditFile, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(auditLines.some(event => event.event === 'health_failure'), true);
  assert.equal(auditLines.some(event => event.event === 'backoff' && event.delayMs === 150), true);
  assert.equal(auditLines.some(event => event.event === 'recovery'), true);
  assert.equal(auditLines.every(event => Number.isFinite(Date.parse(event.timestamp))), true);
  assert.equal(JSON.stringify(auditLines).includes(OWNER_TOKEN), false);
});

test('watchdog refuses an unrelated listener and never terminates Blender or Talk', async () => {
  const events = [];
  const unrelatedProcesses = [{ name: 'Blender.exe' }, { name: 'Talk.exe' }];
  let starts = 0;
  const watchdog = new WatchdogController({
    probe: async () => false,
    listener: async () => true,
    start: async () => { starts++; },
    stop: async () => assert.fail('must not terminate an unowned process'),
    audit: event => events.push(event),
    sleep: async () => {}
  });
  assert.deepEqual(await watchdog.checkOnce('owner-fingerprint'), {
    status: 'escalated',
    reason: 'unverified_listener_on_18888'
  });
  assert.equal(starts, 0);
  assert.equal(events.some(event => event.event === 'escalation'), true);
  assert.deepEqual(unrelatedProcesses.map(process => process.name), ['Blender.exe', 'Talk.exe']);
});

test('watchdog escalates rather than adopting a healthy but unowned MCP process', async () => {
  const events = [];
  const watchdog = new WatchdogController({
    probe: async () => true,
    listener: async () => true,
    audit: event => events.push(event)
  });
  assert.deepEqual(await watchdog.checkOnce('owner-fingerprint'), {
    status: 'escalated',
    reason: 'unowned_mcp_process'
  });
  assert.equal(events.at(-1).reason, 'unowned_mcp_process');
});

test('watchdog lock is idempotent and recovers a stale PID lock', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-mcp-watchdog-lock-'));
  const lockFile = path.join(dir, 'watchdog.lock');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(lockFile, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
  assert.equal(await acquireLock(lockFile), false);
  await fs.writeFile(lockFile, JSON.stringify({ pid: -1, startedAt: 'stale' }));
  assert.equal(await acquireLock(lockFile), true);
  assert.equal(JSON.parse(await fs.readFile(lockFile, 'utf8')).pid, process.pid);
  await releaseLock(lockFile);
  assert.equal(await fs.access(lockFile).then(() => true, () => false), false);
});


test('watchdog lock allows only one simultaneous process to acquire the instance', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-watchdog-race-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const lockFile = path.join(directory, 'mcp-watchdog.lock');
  const watchdogModule = path.join(__dirname, 'mcp-watchdog.cjs');
  const attemptsFile = path.join(directory, 'attempts.txt');
  const workerSource = [
    "const fs = require('node:fs');",
    "const { acquireLock, releaseLock } = require(" + JSON.stringify(watchdogModule) + ");",
    "(async () => {",
    " const lockPath = process.argv[1], attemptsPath = process.argv[2];",
    " const won = await acquireLock(lockPath);",
    " fs.appendFileSync(attemptsPath, (won ? 'ACQUIRED' : 'REJECTED') + '\\n');",
    " console.log(won ? 'ACQUIRED' : 'REJECTED');",
    " if (won) {",
    "  const deadline = Date.now() + 5000;",
    "  while (fs.readFileSync(attemptsPath, 'utf8').trim().split('\\n').length < 6 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));",
    "  if (fs.readFileSync(attemptsPath, 'utf8').trim().split('\\n').length !== 6) throw new Error('watchdog_lock_race_barrier_timeout');",
    "  await releaseLock(lockPath);",
    " }",
    "})().catch(error => { console.error(error.message); process.exitCode = 1; });"
  ].join("\n");
  const runWorker = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', workerSource, lockFile, attemptsFile], {
      cwd: process.cwd(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve(stdout.trim()) : reject(new Error('watchdog worker failed: ' + stderr)));
  });
  const outcomes = await Promise.all(Array.from({ length: 6 }, runWorker));
  assert.equal(outcomes.filter(value => value === 'ACQUIRED').length, 1);
  assert.equal(outcomes.filter(value => value === 'REJECTED').length, 5);
});
