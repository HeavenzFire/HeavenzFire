'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const m = require('./tool-adapters.cjs');
const future = new Date(Date.now() + 3600e3).toISOString();
const scope = { ownerApproved: true, expiresAt: future, targets: ['example.com', '*.example.org'] };

test('inventory is 49 adapters: 39 command, 10 honest stubs', () => {
  const inv = m.inventory();
  assert.equal(inv.counts.total, 49);
  assert.equal(inv.counts.command, 39);
  assert.equal(inv.counts.stubbed, 10);
  assert.equal(new Set(inv.adapters.map(a => a.id)).size, 49);
  for (const a of inv.adapters) {
    assert.ok(m.PHASES.includes(a.phase), a.id);
    assert.equal(a.status, a.kind === 'command' ? 'binary-if-installed+native-fallback' : 'native-implementation');
  }
});

test('scope gate refuses unapproved, expired, out-of-scope, and lab without lab scope', async () => {
  assert.equal((await m.runAdapter('httpx', { target: 'example.com' })).ternary, -1);
  assert.equal((await m.runAdapter('httpx', { target: 'example.com', scope: { ...scope, expiresAt: '2000-01-01T00:00:00Z' } })).reason, 'scope_expired_or_missing_expiry');
  assert.equal((await m.runAdapter('httpx', { target: 'other.test', scope })).reason, 'target_not_in_scope');
  assert.equal((await m.runAdapter('metasploit', { target: 'example.com', scope })).reason, 'lab_phase_requires_lab_scope');
  assert.equal(m.verifyScope(scope, 'https://sub.example.org/x', null).ok, true);
});

test('dry-run is default and never executes', async () => {
  let ran = false;
  const r = await m.runAdapter('httpx', { target: 'example.com', scope, execImpl: async () => { ran = true; } });
  assert.equal(ran, false);
  assert.equal(r.dry_run, true);
  assert.equal(r.ternary, 0);
  assert.deepEqual(r.argv, ['-u', 'example.com', '-silent', '-status-code', '-title']);
  assert.match(r.hash, /^[a-f0-9]{64}$/);
});

test('service adapters do real native work, never fake success', async () => {
  const r = await m.runAdapter('velociraptor', { target: 'example.com', scope: { ...scope, lab: true }, dryRun: false });
  assert.equal(r.native, true);
  assert.equal(r.ternary, 1);
  assert.equal(r.reason, 'host_triage_collected');
  assert.ok(r.data.cpu_count >= 1);
});

test('execution ternary: evidence +1, not-installed native fallback, tool error -1', async () => {
  const ok = await m.runAdapter('httpx', { target: 'example.com', scope, dryRun: false,
    execImpl: async () => ({ exitCode: 0, stdout: 'https://example.com [200]', stderr: '' }) });
  assert.equal(ok.ternary, 1);
  assert.match(ok.evidence_hash, /^[a-f0-9]{64}$/);
  const missing = await m.runAdapter('semgrep', { target: '.', scope: { ...scope, targets: ['.'] }, dryRun: false,
    execImpl: async () => ({ exitCode: -1, stdout: '', stderr: '', notInstalled: true }) });
  assert.equal(missing.native, true);
  assert.equal(missing.binary_not_installed, true);
  assert.equal(missing.reason, 'code_patterns_scanned');
  const err = await m.runAdapter('httpx', { target: 'example.com', scope, dryRun: false,
    execImpl: async () => ({ exitCode: 2, stdout: '', stderr: 'boom' }) });
  assert.equal(err.ternary, -1);
});

test('missing template vars are unknown, not a crash; pipeline is phaselocked', async () => {
  const r = await m.runAdapter('ffuf', { target: 'https://example.com', scope });
  assert.equal(r.ternary, 0);
  assert.equal(r.reason, 'missing_arg_wordlist');
  const plan = m.planPipeline(['nuclei', 'subfinder', 'sigma', 'nope']);
  assert.deepEqual(plan.order, ['subfinder', 'nuclei', 'sigma']);
  assert.deepEqual(plan.unknown, ['nope']);
});

test('ternary consensus: any -1 rejects, any 0 unknown, else +1', () => {
  assert.equal(m.consensus([1, 1]), 1);
  assert.equal(m.consensus([1, 0]), 0);
  assert.equal(m.consensus([1, -1]), -1);
  assert.equal(m.consensus([]), 0);
});

test('ALL 49 adapters do real native work (no zombies)', async t => {
  const http = require('node:http');
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<html><head><title>Fixture</title></head><body><a href="/x">x</a>hello</body></html>');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => server.close(r)));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-adapters-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { leftpad: '1.0.0' } }));
  fs.writeFileSync(path.join(dir, 'app.js'), 'eval(userInput); const k = "x";\n');
  fs.writeFileSync(path.join(dir, 'rule.yml'), 'title: t\nlogsource:\n  product: windows\ndetection:\n  sel: {}\n');
  fs.writeFileSync(path.join(dir, 'bin.dat'), Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.from('hello-world-strings')]));
  const localScope = { ownerApproved: true, lab: true, expiresAt: future,
    targets: ['127.0.0.1', 'localhost', dir, path.join(dir, 'bin.dat')] };
  const fileAdapters = new Set(['semgrep','codeql','trufflehog','gitleaks','syft','grype','trivy','osv-scanner','kubescape','sigma','garak','pyrit','promptfoo','ai-infra-guard']);
  const binAdapters = new Set(['ghidra','rizin','frida','aflpp','libfuzzer','angr']);
  let nativeCount = 0;
  for (const a of m.ADAPTERS) {
    const target = binAdapters.has(a.id) ? path.join(dir, 'bin.dat')
      : fileAdapters.has(a.id) ? dir
      : 'http://127.0.0.1:' + server.address().port + '/';
    const r = await m.runAdapter(a.id, { target, scope: localScope, dryRun: false,
      execImpl: async () => ({ exitCode: -1, stdout: '', stderr: '', notInstalled: true }) });
    assert.equal(r.native, true, a.id + ' must do native work, got ' + JSON.stringify(r).slice(0, 200));
    assert.ok([-1, 0, 1].includes(r.ternary), a.id);
    assert.match(r.evidence_hash, /^[a-f0-9]{64}$/, a.id);
    assert.notEqual(r.reason, 'no_native_implementation', a.id);
    nativeCount++;
  }
  assert.equal(nativeCount, 49);
  assert.equal(m.nativeCoverage(), 49);
  assert.equal(m.inventory().counts.native, 49);
});
