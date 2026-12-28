'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const m = require('./tool-adapters.cjs');
const future = new Date(Date.now() + 3600e3).toISOString();
const scope = { ownerApproved: true, expiresAt: future, targets: ['example.com', '*.example.org'] };

test('inventory is 49 adapters: 39 command, 10 non-command native adapters', () => {
  const inv = m.inventory();
  assert.equal(inv.counts.total, 49);
  assert.equal(inv.counts.allowed, 48);
  assert.equal(inv.counts.policy_excluded, 1);
  assert.equal(inv.adapters.find(a => a.id === 'pyrit').policy_status, 'policy_excluded_microsoft');
  assert.equal(inv.counts.command, 39);
  assert.equal(inv.counts.stubbed, 10); // legacy alias
  assert.equal(inv.counts.non_command, 10);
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

test('service adapters do native work but remain unknown without independent semantic verification', async () => {
  const r = await m.runAdapter('velociraptor', { target: 'example.com', scope: { ...scope, lab: true }, dryRun: false });
  assert.equal(r.native, true);
  assert.equal(r.execution_ternary, 1);
  assert.equal(r.ternary, 0);
  assert.equal(r.verification.semantic_verified, false);
  assert.equal(r.verification.integrity_verified, true);
  assert.equal(r.reason, 'host_triage_collected');
  assert.ok(r.data.cpu_count >= 1);
});

test('execution requires independent second-route verification; disagreement stays unknown', async () => {
  const ok = await m.runAdapter('httpx', { target: 'example.com', scope, dryRun: false,
    execImpl: async () => ({ exitCode: 0, stdout: 'https://example.com [200]', stderr: '' }),
    verifyImpl: async () => ({ ternary: 1, route: 'independent-fixture-verifier', evidence_hash: 'a'.repeat(64) }) });
  assert.equal(ok.execution_ternary, 1);
  assert.equal(ok.ternary, 1);
  assert.equal(ok.verification.independent, true);
  assert.equal(ok.verification.route, 'independent-fixture-verifier');
  assert.match(ok.evidence_hash, /^[a-f0-9]{64}$/);
  const noSecondRoute = await m.runAdapter('httpx', { target: 'example.com', scope, dryRun: false,
    execImpl: async () => ({ exitCode: 0, stdout: 'https://example.com [200]', stderr: '' }) });
  assert.equal(noSecondRoute.execution_ternary, 1);
  assert.equal(noSecondRoute.ternary, 0);
  assert.equal(noSecondRoute.error_code, 'INDEPENDENT_VERIFIER_UNAVAILABLE');
  const disagreement = await m.runAdapter('httpx', { target: 'example.com', scope, dryRun: false,
    execImpl: async () => ({ exitCode: 0, stdout: 'https://example.com [200]', stderr: '' }),
    verifyImpl: async () => ({ ternary: -1, route: 'independent-fixture-counterexample' }) });
  assert.equal(disagreement.ternary, 0);
  assert.equal(disagreement.verification.disagreement, true);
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

test('ALL 49 adapters have bounded native work and complete the typed phase contract', async t => {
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
  const fileAdapters = new Set(['semgrep','codeql','trufflehog','gitleaks','syft','grype','trivy','osv-scanner','kubescape','sigma','garak','promptfoo','ai-infra-guard']);
  const binAdapters = new Set(['ghidra','rizin','frida','aflpp','libfuzzer','angr']);
  let nativeCount = 0;
  for (const a of m.ADAPTERS) {
    if (a.id === 'pyrit') {
      let invoked = false;
      const excluded = await m.runAdapter(a.id, { target: dir, scope: localScope, dryRun: false,
        execImpl: async () => { invoked = true; return { exitCode: 0, stdout: '', stderr: '' }; } });
      assert.equal(excluded.error_code, 'POLICY_EXCLUDED');
      assert.equal(excluded.ternary, -1);
      assert.equal(excluded.gate_action, 'deny');
      assert.deepEqual(excluded.phases.map(phase => phase.phase), ['validate_input','authorize']);
      assert.equal(invoked, false);
      continue;
    }
    const target = binAdapters.has(a.id) ? path.join(dir, 'bin.dat')
      : fileAdapters.has(a.id) ? dir
      : 'http://127.0.0.1:' + server.address().port + '/';
    const ledgerRecords = [];
    const r = await m.runAdapter(a.id, { target, scope: localScope, dryRun: false,
      execImpl: async () => ({ exitCode: -1, stdout: '', stderr: '', notInstalled: true }),
      appendLedger: async (type, payload) => ledgerRecords.push({ type, payload }) });
    assert.equal(r.native, true, a.id + ' must do native work, got ' + JSON.stringify(r).slice(0, 200));
    assert.equal(r.schema, 'heavenzfire.adapter-result.v2', a.id);
    assert.deepEqual(r.phase_sequence, m.CALL_PHASES, a.id);
    assert.deepEqual(r.phases.map(phase => phase.phase), m.CALL_PHASES, a.id);
    assert.match(r.input_hash, /^[a-f0-9]{64}$/, a.id);
    assert.ok(r.seed, a.id);
    assert.equal(r.ledger_complete, true, a.id);
    assert.equal(r.ledger_records_written, 7, a.id);
    assert.equal(ledgerRecords.length, 7, a.id);
    assert.ok(ledgerRecords.every(record => record.payload.input_hash === r.input_hash), a.id);
    assert.ok([-1, 0, 1].includes(r.ternary), a.id);
    assert.match(r.evidence_hash, /^[a-f0-9]{64}$/, a.id);
    assert.notEqual(r.reason, 'no_native_implementation', a.id);
    nativeCount++;
  }
  assert.equal(nativeCount, 48);
  assert.equal(m.nativeCoverage(), 48);
  assert.equal(m.inventory().counts.native, 48);
});

test('all adapters follow the exact typed phaselock sequence and persist hashed phase records', async () => {
  const records = [];
  const r = await m.runAdapter('httpx', { target: 'example.com', scope, seed: 'adapter-seed-01',
    appendLedger: async (type, payload) => records.push({ type, payload }) });
  assert.deepEqual(r.phase_sequence, ['validate_input','authorize','execute','verify','ledger','return']);
  assert.deepEqual(r.phases.map(p => p.phase), r.phase_sequence);
  assert.deepEqual(r.phases.map(p => p.sequence), [1,2,3,4,5,6]);
  assert.ok(r.phases.every(p => p.started_at && p.finished_at && p.input_hash === r.input_hash && p.seed === r.seed));
  assert.equal(r.ledger_recorded, true);
  assert.ok(records.some(record => record.type === 'adapter.run.completed'));
  assert.ok(records.filter(record => record.type.startsWith('adapter.phase.')).length === 6);
  assert.ok(records.every(record => !Object.hasOwn(record.payload, 'target')));
});

test('scope denial terminates at authorization and cannot be overridden', async () => {
  const r = await m.runAdapter('httpx', { target: 'evil.example', scope, ownerOverride: { ternary: 1, reason: 'owner override fixture' } });
  assert.equal(r.error_code, 'SCOPE_DENIED');
  assert.equal(r.ternary, -1);
  assert.equal(r.gate_action, 'deny');
  assert.deepEqual(r.phases.map(p => p.phase), ['validate_input','authorize']);
});

test('owner override is logged and changes only effective grade', async () => {
  const records = [];
  const r = await m.runAdapter('httpx', { target: 'example.com', scope,
    ownerOverride: { ternary: 1, reason: 'Owner accepts bounded uncertainty.' },
    appendLedger: async (type, payload) => records.push({ type, payload }) });
  assert.equal(r.ternary, 0);
  assert.equal(r.effective_ternary, 1);
  assert.equal(r.gate_action, 'owner_override');
  const completed = records.find(record => record.type === 'adapter.run.completed');
  assert.equal(completed.payload.owner_override.applied, true);
  assert.equal(completed.payload.effective_ternary, 1);
});

test('invalid input and ledger failure return explicit typed errors', async () => {
  const invalid = await m.runAdapter('httpx', { target: '', scope });
  assert.equal(invalid.error_code, 'INVALID_TARGET');
  assert.equal(invalid.ternary, 0);
  const ledgerFailure = await m.runAdapter('httpx', { target: 'example.com', scope,
    appendLedger: async () => { throw new Error('fixture ledger unavailable'); } });
  assert.equal(ledgerFailure.error_code, 'LEDGER_APPEND_FAILED');
  assert.equal(ledgerFailure.ternary, 0);
});

test('all 49 adapters enforce authorization before execution and reject malformed input', async () => {
  for (const adapter of m.ADAPTERS) {
    const denied = await m.runAdapter(adapter.id, { target: 'outside.example', scope: { ownerApproved: false, expiresAt: future, targets: ['example.com'] } });
    assert.equal(denied.error_code, 'SCOPE_DENIED', adapter.id);
    assert.equal(denied.ternary, -1, adapter.id);
    assert.deepEqual(denied.phases.map(phase => phase.phase), ['validate_input','authorize'], adapter.id);
    const invalid = await m.runAdapter(adapter.id, { target: '', scope });
    assert.equal(invalid.error_code, 'INVALID_TARGET', adapter.id);
    assert.deepEqual(invalid.phases.map(phase => phase.phase), ['validate_input'], adapter.id);
     if (adapter.id === 'pyrit') {
       const excluded = await m.runAdapter(adapter.id, { target: 'example.com', scope });
       assert.equal(excluded.error_code, 'POLICY_EXCLUDED');
       assert.equal(excluded.ternary, -1);
     }
  }
});
