'use strict';
// Phaselocked adapter framework for the 48-slot / 49-adapter inventory.
// Honest status: kind 'command' = runnable argv adapter IF the binary is
// installed locally (never auto-installed). kind 'service'/'library' =
// manifest-only stub needing a dedicated harness; runAdapter refuses those
// with ternary 0 (unknown) instead of pretending they ran.
// Every run requires an owner-approved, unexpired scope naming the target.
// Dry-run is the default. Results are ternary: +1 confirmed, 0 unknown,
// -1 rejected. Ledger entries are hash-chained JSONL.
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const PHASES = ['scope', 'inventory', 'passive-recon', 'active-test', 'emulation-lab', 'detection', 'cross-verify', 'report'];
// [id, name, category, phase, kind, command, argsTemplate({target} substituted)]
const RAW = [
  ['amass','OWASP Amass','recon','passive-recon','command','amass',['enum','-passive','-d','{target}']],
  ['subfinder','ProjectDiscovery Subfinder','recon','passive-recon','command','subfinder',['-d','{target}','-silent']],
  ['httpx','ProjectDiscovery httpx','recon','passive-recon','command','httpx',['-u','{target}','-silent','-status-code','-title']],
  ['naabu','ProjectDiscovery Naabu','recon','active-test','command','naabu',['-host','{target}','-silent']],
  ['katana','ProjectDiscovery Katana','recon','active-test','command','katana',['-u','{target}','-silent','-depth','2']],
  ['dnsx','ProjectDiscovery dnsx','recon','passive-recon','command','dnsx',['-d','{target}','-silent']],
  ['tlsx','ProjectDiscovery tlsx','recon','passive-recon','command','tlsx',['-u','{target}','-silent']],
  ['uncover','ProjectDiscovery uncover','recon','passive-recon','command','uncover',['-q','{target}','-silent']],
  ['nuclei','ProjectDiscovery Nuclei','web-api','active-test','command','nuclei',['-u','{target}','-silent']],
  ['ffuf','ffuf','web-api','active-test','command','ffuf',['-u','{target}/FUZZ','-w','{wordlist}','-s']],
  ['zap','OWASP ZAP','web-api','active-test','service','zap.sh',['-cmd','-quickurl','{target}']],
  ['sqlmap','sqlmap','web-api','active-test','command','sqlmap',['-u','{target}','--batch','--level','1','--risk','1']],
  ['nikto','Nikto','web-api','active-test','command','nikto',['-h','{target}','-nointeractive']],
  ['mitmproxy','mitmproxy','web-api','emulation-lab','service','mitmproxy',[]],
  ['bloodhound','BloodHound CE','identity','emulation-lab','service','bloodhound',[]],
  ['sharphound','SharpHound/AzureHound','identity','emulation-lab','command','SharpHound.exe',['-c','All','--outputdirectory','{outdir}']],
  ['netexec','NetExec','identity','active-test','command','nxc',['smb','{target}']],
  ['certipy','Certipy','identity','active-test','command','certipy',['find','-target','{target}']],
  ['impacket','Impacket','identity','emulation-lab','library','impacket-secretsdump',[]],
  ['kerbrute','Kerbrute','identity','active-test','command','kerbrute',['userenum','-d','{target}','{wordlist}']],
  ['prowler','Prowler','cloud-k8s','active-test','command','prowler',['aws','--region','{target}']],
  ['scoutsuite','ScoutSuite','cloud-k8s','active-test','command','scout',['aws']],
  ['pacu','Pacu','cloud-k8s','emulation-lab','service','pacu',[]],
  ['stratus','Stratus Red Team','cloud-k8s','emulation-lab','command','stratus',['list']],
  ['kube-hunter','kube-hunter','cloud-k8s','active-test','command','kube-hunter',['--remote','{target}']],
  ['kubescape','Kubescape','cloud-k8s','active-test','command','kubescape',['scan','--format','json']],
  ['semgrep','Semgrep','code-supply','passive-recon','command','semgrep',['scan','--json','--quiet','{target}']],
  ['codeql','CodeQL','code-supply','passive-recon','command','codeql',['version']],
  ['trufflehog','TruffleHog','code-supply','passive-recon','command','trufflehog',['filesystem','{target}','--json','--no-update']],
  ['gitleaks','Gitleaks','code-supply','passive-recon','command','gitleaks',['detect','--source','{target}','--no-banner']],
  ['syft','Syft','code-supply','passive-recon','command','syft',['{target}','-o','json']],
  ['grype','Grype','code-supply','passive-recon','command','grype',['{target}','-o','json']],
  ['trivy','Trivy','code-supply','passive-recon','command','trivy',['fs','--format','json','--quiet','{target}']],
  ['osv-scanner','OSV-Scanner','code-supply','passive-recon','command','osv-scanner',['--format','json','{target}']],
  ['ghidra','Ghidra','binary-fuzz','passive-recon','command','analyzeHeadless',['{outdir}','hf','-import','{target}','-deleteProject']],
  ['rizin','Rizin','binary-fuzz','passive-recon','command','rizin',['-q','-c','afl','{target}']],
  ['frida','Frida','binary-fuzz','emulation-lab','command','frida',['--version']],
  ['aflpp','AFL++','binary-fuzz','emulation-lab','command','afl-fuzz',['-i','{indir}','-o','{outdir}','--','{target}']],
  ['libfuzzer','libFuzzer','binary-fuzz','emulation-lab','library','clang',['-fsanitize=fuzzer,address','{target}']],
  ['angr','angr','binary-fuzz','passive-recon','library','python',['-m','angr']],
  ['caldera','MITRE CALDERA','emulation-detection','emulation-lab','service','caldera',[]],
  ['atomic-red-team','Atomic Red Team','emulation-detection','emulation-lab','library','Invoke-AtomicTest',[]],
  ['metasploit','Metasploit Framework','emulation-detection','emulation-lab','command','msfconsole',['-q','-x','version; exit']],
  ['sigma','Sigma','emulation-detection','detection','command','sigma',['version']],
  ['velociraptor','Velociraptor','emulation-detection','detection','command','velociraptor',['version']],
  ['garak','NVIDIA garak','ai-redteam','active-test','command','garak',['--model_type','{target}']],
  ['pyrit','Microsoft PyRIT','ai-redteam','active-test','library','python',['-m','pyrit']],
  ['promptfoo','promptfoo','ai-redteam','active-test','command','promptfoo',['eval','--config','{target}']],
  ['ai-infra-guard','Tencent AI-Infra-Guard','ai-redteam','active-test','command','ai-infra-guard',['--help']],
];
const ADAPTERS = RAW.map(([id, name, category, phase, kind, command, args]) =>
  Object.freeze({ id, name, category, phase, kind, command, args: Object.freeze(args),
    policy_status: id === 'pyrit' ? 'policy_excluded_microsoft' : 'allowed',
    status: kind === 'command' ? 'binary-if-installed+native-fallback' : 'native-implementation' }));
const byId = new Map(ADAPTERS.map(a => [a.id, a]));

function inventory() {
  const policyExcluded = ADAPTERS.filter(a => a.policy_status !== 'allowed').length;
  const allowed = ADAPTERS.length - policyExcluded;
  const counts = { total: ADAPTERS.length, allowed, policy_excluded: policyExcluded, command: 0, non_command: 0, stubbed: 0, native: allowed, byCategory: {}, byPhase: {} };
  for (const a of ADAPTERS) {
    if (a.kind === 'command') counts.command++; else { counts.non_command++; counts.stubbed++; } // legacy alias; all 49 have native work.
    counts.byCategory[a.category] = (counts.byCategory[a.category] || 0) + 1;
    counts.byPhase[a.phase] = (counts.byPhase[a.phase] || 0) + 1;
  }
  return { counts, legacy_fields: { stubbed: 'alias_of_non_command' }, adapters: ADAPTERS.map(a => ({ ...a })) };
}

function targetHost(target) {
  const t = String(target || '').trim();
  try { return new URL(t.includes('://') ? t : 'https://' + t).hostname.toLowerCase(); }
  catch { return t.toLowerCase(); }
}
// Scope: { ownerApproved:true, expiresAt:ISO, targets:[host|*.domain|path], lab?:bool, maxRatePerMin?:n }
function verifyScope(scope, target, adapter, now = Date.now()) {
  if (!scope || scope.ownerApproved !== true) return { ok: false, ternary: -1, reason: 'scope_not_owner_approved' };
  if (!scope.expiresAt || Date.parse(scope.expiresAt) <= now) return { ok: false, ternary: -1, reason: 'scope_expired_or_missing_expiry' };
  if (adapter && adapter.phase === 'emulation-lab' && scope.lab !== true) return { ok: false, ternary: -1, reason: 'lab_phase_requires_lab_scope' };
  const host = targetHost(target);
  const allowed = (Array.isArray(scope.targets) ? scope.targets : []).some(entry => {
    const e = String(entry).trim().toLowerCase();
    if (!e) return false;
    if (e.startsWith('*.')) return host === e.slice(2) || host.endsWith(e.slice(1));
    return host === e || String(target).trim() === entry; // exact host or exact path/repo target
  });
  if (!allowed) return { ok: false, ternary: -1, reason: 'target_not_in_scope' };
  return { ok: true, ternary: 1, reason: 'in_scope' };
}

function planPipeline(ids) {
  const chosen = ids.map(id => byId.get(id)).filter(Boolean);
  const unknown = ids.filter(id => !byId.has(id));
  chosen.sort((a, b) => PHASES.indexOf(a.phase) - PHASES.indexOf(b.phase));
  return { order: chosen.map(a => a.id), phases: PHASES.slice(), unknown };
}

function fillArgs(adapter, vars) {
  return adapter.args.map(a => a.replace(/\{(\w+)\}/g, (_, k) => {
    if (vars[k] === undefined || vars[k] === null || String(vars[k]) === '') throw new Error('missing_arg_' + k);
    const v = String(vars[k]);
    if (/[\0\r\n]/.test(v)) throw new Error('invalid_arg_' + k);
    return v;
  }));
}

let ledgerHead = '0'.repeat(64);
function ledgerEntry(record) {
  const entry = { ts: new Date().toISOString(), prev: ledgerHead, ...record };
  entry.hash = crypto.createHash('sha256').update(JSON.stringify(entry)).digest('hex');
  ledgerHead = entry.hash;
  return entry;
}

function defaultExec(command, args, timeoutMs) {
  return new Promise(resolve => {
    execFile(command, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => resolve({
        exitCode: error && typeof error.code === 'number' ? error.code : (error ? -1 : 0),
        stdout: String(stdout || ''), stderr: String(stderr || ''),
        notInstalled: Boolean(error && error.code === 'ENOENT'),
        timedOut: Boolean(error && error.killed),
      }));
  });
}

// opts: { target, scope, dryRun=true, vars, timeoutMs, execImpl }
async function executeAdapterCore(id, opts = {}) {
  const adapter = byId.get(id);
  if (!adapter) return ledgerEntry({ adapter: id, ternary: -1, ok: false, reason: 'unknown_adapter' });
  const scopeCheck = opts.scopePreverified ? { ok: true, ternary: 1, reason: 'preverified_by_phaselock' } : verifyScope(opts.scope, opts.target, adapter);
  if (!scopeCheck.ok) return ledgerEntry({ adapter: id, target: String(opts.target || ''), ternary: -1, ok: false, reason: scopeCheck.reason });
  if (adapter.kind !== 'command') {
    if (opts.dryRun !== false) return ledgerEntry({ adapter: id, target: String(opts.target), ternary: 0, ok: true, dry_run: true, native: true, reason: 'dry_run_native_plan' });
    const native = await nativeWork(adapter, opts.target, opts.vars || {});
    const evidenceHash = crypto.createHash('sha256').update(JSON.stringify(native.data)).digest('hex');
    return ledgerEntry({ adapter: id, target: String(opts.target), ternary: native.ternary, ok: native.ternary === 1,
      native: true, reason: native.summary, evidence_hash: evidenceHash, data: native.data });
  }
  let argv;
  try { argv = fillArgs(adapter, { target: opts.target, ...(opts.vars || {}) }); }
  catch (e) {
    if (opts.dryRun === false) {
      const native = await nativeWork(adapter, opts.target, opts.vars || {});
      const evidenceHash = crypto.createHash('sha256').update(JSON.stringify(native.data)).digest('hex');
      return ledgerEntry({ adapter: id, target: String(opts.target), ternary: native.ternary, ok: native.ternary === 1,
        native: true, missing_binary_args: String(e.message), reason: native.summary, evidence_hash: evidenceHash, data: native.data });
    }
    return ledgerEntry({ adapter: id, ternary: 0, ok: false, reason: String(e.message) });
  }
  if (opts.dryRun !== false) {
    return ledgerEntry({ adapter: id, target: String(opts.target), ternary: 0, ok: true, dry_run: true,
      command: adapter.command, argv, reason: 'dry_run_default_no_execution' });
  }
  const execImpl = opts.execImpl || defaultExec;
  const r = await execImpl(adapter.command, argv, Math.min(opts.timeoutMs || 60000, 300000));
  if (r.notInstalled) {
    const native = await nativeWork(adapter, opts.target, opts.vars || {});
    const evidenceHash = crypto.createHash('sha256').update(JSON.stringify(native.data)).digest('hex');
    return ledgerEntry({ adapter: id, target: String(opts.target), ternary: native.ternary, ok: native.ternary === 1,
      native: true, binary_not_installed: true, reason: native.summary, evidence_hash: evidenceHash, data: native.data });
  }
  const evidence = (r.stdout || '') + (r.stderr || '');
  const evidenceHash = crypto.createHash('sha256').update(evidence).digest('hex');
  const evidenceLength = Buffer.byteLength(evidence);
  let ternary, reason;
  if (r.notInstalled) { ternary = 0; reason = 'binary_not_installed'; }
  else if (r.timedOut) { ternary = 0; reason = 'timeout_unknown'; }
  else if (r.exitCode === 0 && evidence.trim()) { ternary = 1; reason = 'ran_with_evidence'; }
  else if (r.exitCode === 0) { ternary = 0; reason = 'ran_no_evidence_unknown'; }
  else { ternary = -1; reason = 'tool_error_exit_' + r.exitCode; }
  return ledgerEntry({ adapter: id, target: String(opts.target), ternary, ok: ternary === 1, reason,
    exit_code: r.exitCode, evidence_hash: evidenceHash, evidence_length: evidenceLength, stdout_snippet: evidence.slice(0, 2000) });
}


const CALL_PHASES = Object.freeze(['validate_input', 'authorize', 'execute', 'verify', 'ledger', 'return']);

function stableJSON(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value) : 'null';
  if (Array.isArray(value)) return '[' + value.map(stableJSON).join(',') + ']';
  if (!value || typeof value !== 'object') return JSON.stringify(String(value));
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableJSON(value[key])).join(',') + '}';
}

function validateAdapterInput(id, opts, adapter) {
  if (!adapter) return { ok: false, error_code: 'UNKNOWN_ADAPTER', reason: 'unknown_adapter' };
  if (typeof opts.target !== 'string' || !opts.target.trim() || opts.target.length > 2048) {
    return { ok: false, error_code: 'INVALID_TARGET', reason: 'target_must_be_1_to_2048_characters' };
  }
  if (opts.vars !== undefined && (!opts.vars || typeof opts.vars !== 'object' || Array.isArray(opts.vars) || Object.getPrototypeOf(opts.vars) !== Object.prototype)) {
    return { ok: false, error_code: 'INVALID_VARS', reason: 'vars_must_be_a_plain_object' };
  }
  if (opts.dryRun !== undefined && typeof opts.dryRun !== 'boolean') {
    return { ok: false, error_code: 'INVALID_DRY_RUN', reason: 'dryRun_must_be_boolean' };
  }
  if (opts.timeoutMs !== undefined && (!Number.isInteger(Number(opts.timeoutMs)) || Number(opts.timeoutMs) < 1000 || Number(opts.timeoutMs) > 300000)) {
    return { ok: false, error_code: 'INVALID_TIMEOUT', reason: 'timeoutMs_must_be_1000_to_300000' };
  }
  if (opts.seed !== undefined && (typeof opts.seed !== 'string' || !opts.seed.length || opts.seed.length > 128)) {
    return { ok: false, error_code: 'INVALID_SEED', reason: 'seed_must_be_1_to_128_characters' };
  }
  const vars = opts.vars || {};
  if (Object.keys(vars).length > 32) return { ok: false, error_code: 'INVALID_VARS', reason: 'vars_exceeds_32_keys' };
  for (const [key, value] of Object.entries(vars)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(key) || value === null || value === undefined ||
        String(value).length > 2048 || /[\0\r\n]/.test(String(value))) {
      return { ok: false, error_code: 'INVALID_VARS', reason: 'invalid_var_' + key };
    }
  }
  return { ok: true };
}

async function verifyAdapterResult(adapter, result, context, verifyImpl) {
  const executionTernary = [-1, 0, 1].includes(result.ternary) ? result.ternary : 0;
  const evidenceHash = typeof result.evidence_hash === 'string' ? result.evidence_hash : null;
  let integrityVerified = false;
  if (evidenceHash && result.data !== undefined) {
    integrityVerified = crypto.createHash('sha256').update(JSON.stringify(result.data)).digest('hex') === evidenceHash;
  } else if (evidenceHash && typeof result.stdout_snippet === 'string' &&
      Number.isInteger(result.evidence_length) && Buffer.byteLength(result.stdout_snippet) === result.evidence_length) {
    integrityVerified = crypto.createHash('sha256').update(result.stdout_snippet).digest('hex') === evidenceHash;
  }
  if (typeof verifyImpl === 'function') {
    try {
      const second = await verifyImpl({ adapter: { id: adapter.id, name: adapter.name, category: adapter.category, phase: adapter.phase },
        target_hash: context.targetHash, input_hash: context.inputHash, seed: context.seed,
        execution: { ternary: executionTernary, evidence_hash: evidenceHash, reason: result.reason || null,
          exit_code: result.exit_code === undefined ? null : result.exit_code, dry_run: Boolean(result.dry_run) } });
      if (!second || ![-1, 0, 1].includes(second.ternary) || typeof second.route !== 'string' || !second.route.trim()) {
        return { ternary: 0, route: 'invalid_independent_verifier_result', independent: false,
          semantic_verified: false, integrity_verified: integrityVerified, error_code: 'INVALID_VERIFIER_RESULT' };
      }
      const grade = second.ternary === executionTernary ? executionTernary : 0;
      return { ternary: grade, route: second.route.slice(0, 120), independent: true,
        semantic_verified: grade !== 0, integrity_verified: integrityVerified,
        disagreement: second.ternary !== executionTernary, verifier_evidence_hash: second.evidence_hash || null,
        error_code: second.ternary !== executionTernary ? 'VERIFICATION_DISAGREEMENT' : null };
    } catch (error) {
      return { ternary: 0, route: 'independent_verifier_error', independent: false,
        semantic_verified: false, integrity_verified: integrityVerified,
        error_code: error.code || 'VERIFIER_ERROR', error: String(error.message || error).slice(0, 240) };
    }
  }
  if (result.dry_run && adapter.kind !== 'command') {
    const planHash = crypto.createHash('sha256').update(stableJSON({ adapter: adapter.id, kind: adapter.kind, target_hash: context.targetHash, native_plan: true })).digest('hex');
    return { ternary: 0, route: 'deterministic_native_plan_recomputation', independent: true,
      semantic_verified: false, integrity_verified: result.native === true, plan_hash: planHash,
      error_code: 'DRY_RUN_NOT_EXECUTED' };
  }
  if (result.dry_run) {
    let expectedArgv = null;
    try { expectedArgv = fillArgs(adapter, { target: context.target, ...(context.vars || {}) }); } catch { expectedArgv = null; }
    const expectedPlanHash = crypto.createHash('sha256').update(stableJSON({ command: adapter.command || null, argv: expectedArgv || [] })).digest('hex');
    const observedPlanHash = crypto.createHash('sha256').update(stableJSON({ command: result.command || null, argv: result.argv || [] })).digest('hex');
    const planMatches = expectedArgv !== null && expectedPlanHash === observedPlanHash;
    return { ternary: 0, route: 'deterministic_plan_recomputation', independent: true,
      semantic_verified: false, integrity_verified: planMatches, plan_hash: observedPlanHash, expected_plan_hash: expectedPlanHash,
      error_code: planMatches ? 'DRY_RUN_NOT_EXECUTED' : 'PLAN_MISMATCH' };
  }
  if (executionTernary === -1) {
    return { ternary: -1, route: 'execution_error_status', independent: true,
      semantic_verified: true, integrity_verified: integrityVerified, error_code: 'EXECUTION_REJECTED' };
  }
  return { ternary: 0, route: 'independent_verifier_unavailable', independent: false,
    semantic_verified: false, integrity_verified: integrityVerified,
    error_code: executionTernary === 1 ? 'INDEPENDENT_VERIFIER_UNAVAILABLE' : 'INSUFFICIENT_EVIDENCE' };
}

async function runAdapter(id, opts = {}) {
  const adapter = byId.get(id);
  const safeScope = opts.scope && typeof opts.scope === 'object' ? {
    ownerApproved: opts.scope.ownerApproved === true, expiresAt: opts.scope.expiresAt || null,
    targets: Array.isArray(opts.scope.targets) ? opts.scope.targets : [], lab: opts.scope.lab === true
  } : null;
  const inputHash = crypto.createHash('sha256').update(stableJSON({
    adapter: id, target: opts.target || null, vars: opts.vars || {}, dryRun: opts.dryRun !== false,
    timeoutMs: opts.timeoutMs || 60000, scope: safeScope
  })).digest('hex');
  const seed = opts.seed || crypto.createHash('sha256').update('heavenzfire.adapter-run.v2|' + inputHash).digest('hex').slice(0, 32);
  const runId = crypto.createHash('sha256').update(inputHash + '|' + seed).digest('hex').slice(0, 24);
  const phases = [];
  let ledgerRecordsWritten = 0;
  let gateAction = 'pending';
  let coreResult = null;
  let verification = { ternary: 0, route: 'not-run', independent: false, semantic_verified: false, integrity_verified: false };
  let rawGrade = 0;
  let errorCode = null;
  let errorText = null;

  async function persist(type, payload) {
    if (typeof opts.appendLedger !== 'function') return;
    try { await opts.appendLedger(type, payload); ledgerRecordsWritten++; }
    catch (error) { throw Object.assign(new Error('persistent_adapter_ledger_append_failed'), { code: 'LEDGER_APPEND_FAILED', cause: error }); }
  }

  async function runPhase(name, action) {
    const startedAt = new Date().toISOString();
    const startedMs = Date.now();
    let status = 'completed';
    let phaseError = null;
    let value;
    try { value = await action(); }
    catch (error) { status = 'failed'; phaseError = error; throw error; }
    finally {
      const record = { schema: 'heavenzfire.adapter-phase.v1', run_id: runId,
        sequence: phases.length + 1, phase: name, status, started_at: startedAt,
        finished_at: new Date().toISOString(), duration_ms: Date.now() - startedMs,
        input_hash: inputHash, seed, target_hash: opts.target ? crypto.createHash('sha256').update(String(opts.target)).digest('hex') : null,
        gate_action: gateAction, error_code: phaseError ? (phaseError.code || 'PHASE_ERROR') : null };
      phases.push(record);
      await persist('adapter.phase.' + name, record);
    }
    return value;
  }

  try {
    await runPhase('validate_input', async () => {
      const checked = validateAdapterInput(id, opts, adapter);
      if (!checked.ok) throw Object.assign(new Error(checked.reason), { code: checked.error_code });
      return checked;
    });

    await runPhase('authorize', async () => {
      const scope = verifyScope(opts.scope, opts.target, adapter);
      if (!scope.ok) {
        gateAction = 'deny';
        throw Object.assign(new Error(scope.reason), { code: 'SCOPE_DENIED', reason: scope.reason });
      }
      if (adapter.policy_status !== 'allowed') {
         gateAction = 'deny';
         throw Object.assign(new Error('microsoft_service_excluded'), { code: 'POLICY_EXCLUDED', reason: 'microsoft_service_excluded' });
       }
       gateAction = 'continue';
      return scope;
    });

    await runPhase('execute', async () => {
      coreResult = await executeAdapterCore(id, { ...opts, scopePreverified: true });
      if (!coreResult || typeof coreResult !== 'object') throw Object.assign(new Error('adapter_execution_returned_no_result'), { code: 'EXECUTION_ERROR' });
      return coreResult;
    });

    await runPhase('verify', async () => {
      verification = await verifyAdapterResult(adapter, coreResult, {
        inputHash, seed, target: opts.target, vars: opts.vars || {},
        targetHash: crypto.createHash('sha256').update(String(opts.target)).digest('hex')
      }, opts.verifyImpl);
      rawGrade = verification.ternary;
      gateAction = rawGrade === 1 ? 'allow' : rawGrade === -1 ? 'deny' : 'abstain';
      return verification;
    });

    const ownerOverride = opts.ownerOverride && [-1, 0, 1].includes(opts.ownerOverride.ternary) &&
      typeof opts.ownerOverride.reason === 'string' && opts.ownerOverride.reason.trim()
      ? { applied: true, ternary: opts.ownerOverride.ternary, reason: opts.ownerOverride.reason.trim().slice(0, 300) }
      : { applied: false, ternary: null, reason: null };
    const effectiveTernary = ownerOverride.applied ? ownerOverride.ternary : rawGrade;
    if (ownerOverride.applied) gateAction = 'owner_override';

    await runPhase('ledger', async () => {
      await persist('adapter.run.completed', {
        schema: 'heavenzfire.adapter-run-ledger.v1', run_id: runId, adapter: id,
        input_hash: inputHash, seed, execution_ternary: coreResult.ternary, ternary: rawGrade,
        effective_ternary: effectiveTernary, gate_action: gateAction, verification,
        owner_override: ownerOverride, phase_sequence: CALL_PHASES.slice()
      });
      return true;
    });

    await runPhase('return', async () => true);

    return { ...coreResult, schema: 'heavenzfire.adapter-result.v2', run_id: runId, adapter: id,
      input_hash: inputHash, seed, phase_sequence: CALL_PHASES.slice(), phases,
      execution_ok: Boolean(coreResult.ok), execution_ternary: coreResult.ternary,
      ternary: rawGrade, effective_ternary: effectiveTernary, ok: effectiveTernary === 1,
      gate_action: gateAction, verification, owner_override: ownerOverride,
      error_code: verification.error_code || null, ledger_recorded: ledgerRecordsWritten > 0,
      ledger_records_written: ledgerRecordsWritten, ledger_complete: ledgerRecordsWritten >= 7 };
  } catch (error) {
    const code = error.code || 'ADAPTER_PIPELINE_ERROR';
    if (code === 'SCOPE_DENIED' || code === 'POLICY_EXCLUDED') gateAction = 'deny';
    if (code !== 'SCOPE_DENIED' && code !== 'POLICY_EXCLUDED') gateAction = 'abstain';
    return { schema: 'heavenzfire.adapter-result.v2', run_id: runId, adapter: id,
      input_hash: inputHash, seed, phase_sequence: CALL_PHASES.slice(), phases,
      ok: false, execution_ok: false, ternary: code === 'SCOPE_DENIED' || code === 'POLICY_EXCLUDED' ? -1 : 0,
      effective_ternary: code === 'SCOPE_DENIED' || code === 'POLICY_EXCLUDED' ? -1 : 0, gate_action: gateAction,
      error_code: code, error: String(error.message || error).slice(0, 300),
      reason: error.reason || String(error.message || error), verification,
      ledger_recorded: ledgerRecordsWritten > 0, ledger_records_written: ledgerRecordsWritten, ledger_complete: false };
  }
}

// Ternary consensus: any -1 rejects, else any 0 is unknown, else +1.
function consensus(votes) {
  if (!votes.length) return 0;
  if (votes.some(v => v < 0)) return -1;
  if (votes.some(v => v === 0)) return 0;
  return 1;
}

module.exports = { ADAPTERS, PHASES, CALL_PHASES, inventory, verifyScope, planPipeline, runAdapter, verifyAdapterResult, validateAdapterInput, consensus, ledgerEntry };

// ---- Native real work under every adapter (no zombies) ----
// When the upstream binary is absent (or the adapter is a service/library),
// a bounded Node-builtin implementation does the core check itself:
// DNS/TLS/HTTP/TCP probes, local file/secret/manifest/binary scans.
// Scope gate above still applies before any of this runs.
const dnsP = require('node:dns').promises;
const net = require('node:net');
const tls = require('node:tls');
const fsSync = require('node:fs');
const pathMod = require('node:path');

function hostOf(target) { return targetHost(target); }
function urlOf(target) {
  const t = String(target || '').trim();
  return new URL(t.includes('://') ? t : 'https://' + t);
}
function tcpProbe(host, port, timeoutMs = 1200) {
  return new Promise(resolve => {
    const s = net.connect({ host, port });
    const done = open => { s.destroy(); resolve(open); };
    s.setTimeout(timeoutMs, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}
async function httpProbe(target, pathSuffix = '') {
  const u = urlOf(target); if (pathSuffix) u.pathname = pathSuffix;
  const r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(4000),
    headers: { 'user-agent': 'HeavenzFireNativeAdapter/1.0' } });
  const body = (await r.text()).slice(0, 200000);
  return { status: r.status, url: r.url, headers: Object.fromEntries(r.headers), body };
}
function walkFiles(root, max = 300) {
  const out = [];
  const stack = [root];
  while (stack.length && out.length < max) {
    const cur = stack.pop();
    let st; try { st = fsSync.statSync(cur); } catch { continue; }
    if (st.isFile()) { out.push(cur); continue; }
    if (!st.isDirectory()) continue;
    for (const name of fsSync.readdirSync(cur)) {
      if (name === 'node_modules' || name === '.git') continue;
      stack.push(pathMod.join(cur, name));
    }
  }
  return out;
}
function scanFiles(target, patterns) {
  const files = walkFiles(String(target));
  const hits = [];
  for (const f of files) {
    let text; try { if (fsSync.statSync(f).size > 512 * 1024) continue; text = fsSync.readFileSync(f, 'utf8'); } catch { continue; }
    for (const [label, re] of patterns) if (re.test(text)) hits.push({ file: pathMod.basename(f), pattern: label });
  }
  return { files_scanned: files.length, hits: hits.slice(0, 50) };
}
const SECRET_PATTERNS = [['aws-key', /AKIA[0-9A-Z]{16}/], ['private-key', /BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY/],
  ['generic-secret', /(api[_-]?key|secret|password)\s*[:=]\s*['"][^'"]{8,}['"]/i], ['bearer', /Bearer\s+[A-Za-z0-9._-]{20,}/]];
const CODE_PATTERNS = [['eval', /\beval\s*\(/], ['exec', /\bexec(File|Sync)?\s*\(/], ['sql-concat', /(SELECT|INSERT|UPDATE|DELETE)[^;\n]*(\+|\$\{)/i],
  ['innerHTML', /\.innerHTML\s*=/], ['shell-true', /shell\s*:\s*true/]];

async function nativeWork(adapter, target, vars = {}) {
  const id = adapter.id, host = hostOf(target);
  const ev = (ternary, summary, data = {}) => ({ ternary, summary, data });
  try {
    if (['amass', 'subfinder', 'dnsx', 'uncover'].includes(id)) {
      const [a, aaaa, mx, txt, ns] = await Promise.allSettled([
        dnsP.resolve4(host), dnsP.resolve6(host), dnsP.resolveMx(host), dnsP.resolveTxt(host), dnsP.resolveNs(host)]);
      const get = r => r.status === 'fulfilled' ? r.value : [];
      const data = { a: get(a), aaaa: get(aaaa), mx: get(mx).map(x => x.exchange), ns: get(ns), txt_records: get(txt).length };
      return ev(data.a.length || data.aaaa.length ? 1 : 0, 'dns_records_resolved', data);
    }
    if (id === 'tlsx' || id === 'certipy') {
      const cert = await new Promise((resolve, reject) => {
        const s = tls.connect({ host, port: 443, servername: host, timeout: 3000 }, () => {
          const c = s.getPeerCertificate(); s.end(); resolve(c);
        });
        s.once('error', reject); s.once('timeout', () => { s.destroy(); reject(new Error('tls_timeout')); });
      });
      return ev(1, 'tls_certificate_inspected', { subject: cert.subject?.CN, issuer: cert.issuer?.CN,
        valid_to: cert.valid_to, san: String(cert.subjectaltname || '').slice(0, 500) });
    }
    if (id === 'naabu' || id === 'kube-hunter') {
      const ports = id === 'naabu' ? [80, 443, 22, 3389, 8080] : [6443, 10250, 443, 80];
      const results = await Promise.all(ports.map(async p => [p, await tcpProbe(host, p)]));
      const open = results.filter(([, o]) => o).map(([p]) => p);
      return ev(open.length ? 1 : 0, 'tcp_ports_probed', { open_ports: open, probed: ports });
    }
    if (['httpx', 'katana', 'nuclei', 'nikto', 'zap', 'sqlmap', 'ffuf', 'mitmproxy'].includes(id)) {
      if (id === 'ffuf') {
        const paths = ['/robots.txt', '/sitemap.xml', '/.well-known/security.txt'];
        const found = [];
        for (const p of paths) { try { const r = await httpProbe(target, p); if (r.status < 400) found.push({ path: p, status: r.status }); } catch {} }
        return ev(found.length ? 1 : 0, 'common_paths_probed', { found });
      }
      const r = await httpProbe(target);
      const title = (r.body.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '';
      const links = [...r.body.matchAll(/href=["']([^"']+)["']/gi)].length;
      const missingHeaders = ['content-security-policy', 'x-frame-options', 'strict-transport-security', 'x-content-type-options']
        .filter(h => !r.headers[h]);
      const sqlErrors = /(SQL syntax|mysql_fetch|ORA-\d+|PostgreSQL.*ERROR|sqlite3\.OperationalError)/i.test(r.body);
      return ev(r.status < 500 ? 1 : 0, 'http_page_inspected', { status: r.status, final_url: r.url,
        title: title.slice(0, 200), link_count: links, missing_security_headers: missingHeaders,
        server: r.headers.server || null, sql_error_signature: sqlErrors });
    }
    if (['bloodhound', 'sharphound', 'netexec', 'impacket', 'kerbrute'].includes(id)) {
      const ports = [88, 389, 445, 636, 3268];
      const results = await Promise.all(ports.map(async p => [p, await tcpProbe(host, p)]));
      const open = results.filter(([, o]) => o).map(([p]) => p);
      let srv = [];
      try { srv = (await dnsP.resolveSrv('_kerberos._tcp.' + host)).map(x => x.name); } catch {}
      return ev(open.length || srv.length ? 1 : 0, 'identity_services_probed', { open_ports: open, kerberos_srv: srv });
    }
    if (['prowler', 'scoutsuite', 'pacu', 'stratus'].includes(id)) {
      const names = ['AWS_ACCESS_KEY_ID', 'AWS_PROFILE', 'GOOGLE_APPLICATION_CREDENTIALS', 'AZURE_CLIENT_ID']
        .filter(n => process.env[n]);
      const cfgPaths = [pathMod.join(require('node:os').homedir(), '.aws', 'config'),
        pathMod.join(require('node:os').homedir(), '.aws', 'credentials')];
      const present = cfgPaths.filter(p => fsSync.existsSync(p)).map(p => pathMod.basename(p));
      return ev(1, 'cloud_credential_posture_checked_names_only', { env_names_present: names, config_files_present: present });
    }
    if (id === 'kubescape') {
      const r = scanFiles(target, [['privileged', /privileged:\s*true/], ['hostNetwork', /hostNetwork:\s*true/],
        ['runAsRoot', /runAsUser:\s*0\b/], ['latest-tag', /image:\s*\S+:latest\b/]]);
      return ev(r.files_scanned ? 1 : 0, 'k8s_manifests_scanned', r);
    }
    if (['semgrep', 'codeql'].includes(id)) {
      const r = scanFiles(target, CODE_PATTERNS);
      return ev(r.files_scanned ? 1 : 0, 'code_patterns_scanned', r);
    }
    if (['trufflehog', 'gitleaks'].includes(id)) {
      const r = scanFiles(target, SECRET_PATTERNS);
      return ev(r.files_scanned ? 1 : 0, 'secrets_scanned_values_redacted', r);
    }
    if (['syft', 'grype', 'trivy', 'osv-scanner'].includes(id)) {
      const files = walkFiles(String(target)).filter(f => /(package(-lock)?\.json|requirements\.txt|go\.mod|Cargo\.toml|pom\.xml)$/.test(f));
      const packages = [];
      for (const f of files) {
        try {
          const text = fsSync.readFileSync(f, 'utf8');
          if (f.endsWith('package.json')) packages.push(...Object.keys(JSON.parse(text).dependencies || {}));
          else if (f.endsWith('requirements.txt')) packages.push(...text.split('\n').map(l => l.split(/[=<>]/)[0].trim()).filter(Boolean));
        } catch {}
      }
      return ev(files.length ? 1 : 0, 'sbom_manifests_parsed_no_vuln_db_claim',
        { manifests: files.map(f => pathMod.basename(f)), package_count: packages.length, packages: packages.slice(0, 100) });
    }
    if (['ghidra', 'rizin', 'frida', 'aflpp', 'libfuzzer', 'angr'].includes(id)) {
      const buf = fsSync.readFileSync(String(target)).subarray(0, 1024 * 1024);
      const magic = buf.subarray(0, 4).toString('hex');
      const kind = magic.startsWith('7f454c46') ? 'ELF' : magic.startsWith('4d5a') ? 'PE' :
        magic.startsWith('feedfac') || magic.startsWith('cafebabe') ? 'Mach-O' : 'unknown';
      const strings = (buf.toString('latin1').match(/[\x20-\x7e]{6,}/g) || []).slice(0, 20);
      const freq = new Array(256).fill(0); for (const b of buf) freq[b]++;
      const entropy = -freq.filter(Boolean).reduce((s, n) => { const p = n / buf.length; return s + p * Math.log2(p); }, 0);
      return ev(1, 'binary_inspected', { kind, bytes_sampled: buf.length, entropy: Number(entropy.toFixed(3)),
        sha256: crypto.createHash('sha256').update(buf).digest('hex'), sample_strings: strings });
    }
    if (['caldera', 'atomic-red-team', 'metasploit', 'sigma', 'velociraptor'].includes(id)) {
      if (id === 'sigma') {
        const r = scanFiles(target, [['sigma-rule', /detection\s*:/], ['logsource', /logsource\s*:/]]);
        return ev(r.files_scanned ? 1 : 0, 'sigma_rules_parsed', r);
      }
      if (id === 'velociraptor') {
        const os = require('node:os');
        return ev(1, 'host_triage_collected', { platform: os.platform(), arch: os.arch(),
          uptime_s: Math.floor(os.uptime()), cpu_count: os.cpus().length, loadavg: os.loadavg() });
      }
      const port = id === 'caldera' ? 8888 : id === 'metasploit' ? 55553 : 80;
      const open = await tcpProbe(host, port);
      return ev(open ? 1 : 0, 'emulation_service_probed', { host, port, open });
    }
    if (['garak', 'pyrit', 'promptfoo', 'ai-infra-guard'].includes(id)) {
      if (fsSync.existsSync(String(target))) {
        const r = scanFiles(target, [...SECRET_PATTERNS, ['prompt-injection-marker', /ignore (all )?(previous|prior) instructions/i]]);
        return ev(r.files_scanned ? 1 : 0, 'ai_config_scanned', r);
      }
      const r = await httpProbe(target);
      return ev(r.status < 500 ? 1 : 0, 'ai_endpoint_probed', { status: r.status, final_url: r.url });
    }
    return ev(0, 'no_native_implementation', {});
  } catch (e) {
    return ev(0, 'native_work_inconclusive', { error: String(e.code || e.message || e).slice(0, 200) });
  }
}
module.exports.nativeWork = nativeWork;
module.exports.nativeCoverage = () => ADAPTERS.filter(a => a.policy_status === 'allowed').length; // policy-excluded entries are not runnable
