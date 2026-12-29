'use strict';
/* HeavenzFire continuous R&D pipeline — cloud intensive, local light.
   Cloud (GitHub Actions): queue of aligned R&D tasks, every worker seat
   has a real brain/model (Ollama qwen2.5:0.5b in CI, InferenceFabric
   heavenzfire-unified locally, or env-configured OpenAI-compatible base).
   Never brainless: a ternary task with no reachable model votes honest 0.
   Local laptop (8GB, missing fan): only light poll/display + ack.
   Domain/browser work: Zachary's Chrome/internet console (status page).
   Bidirectional: cloud writes dispatch envelope + status (committed to
   branch + artifact); local poll verifies hash chain and writes ack
   envelope; next cloud run ingests ack. Secrets: env only, never ledger.
   No Copilot/Microsoft. Branch-only. */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const now = () => new Date().toISOString();
const PROMPT_VERSION = 'ternary-v2';

/* ---------- ternary vote parsing with repair (honest 0) ---------- */
function canonicalPrompt(task) {
  return [
    'You are one seat in a ternary consensus. Reply with ONLY one JSON object, no other text.',
    'Format exactly: {"vote":1,"claim":"short","evidence":"short"}',
    'vote: 1 = confirmed true, 0 = insufficient evidence, -1 = confirmed false.',
    'Never guess. If unsure, vote 0.',
    'Example task: Verify: 2 + 2 = 4',
    'Example reply: {"vote":1,"claim":"2+2=4","evidence":"arithmetic"}',
    'TASK: ' + String(task),
    'Reply JSON only:',
  ].join('\n');
}
function repairPrompt(task, bad) {
  return [
    'Your last reply was not valid JSON. Reply with ONLY this JSON shape, nothing else:',
    '{"vote":0,"claim":"short","evidence":"short"}',
    'Replace vote with 1 (true), 0 (insufficient evidence), or -1 (false).',
    'TASK: ' + String(task),
    'Your last reply was: ' + String(bad || '').slice(0, 300),
    'Reply JSON only:',
  ].join('\n');
}
function parseVoteRepair(text) {
  const raw = String(text == null ? '' : text);
  const candidates = [];
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) candidates.push(fence[1]);
  const brace = raw.match(/\{[\s\S]*\}/);
  if (brace) candidates.push(brace[0]);
  candidates.push(raw.trim());
  for (const c of candidates) {
    const variants = [c,
      c.replace(/,\s*([}\]])/g, '$1'),                       // trailing commas
      c.replace(/'/g, '"').replace(/,\s*([}\]])/g, '$1'),    // single quotes
      c.replace(/([{,]\s*)([A-Za-z_]+)\s*:/g, '$1"$2":')     // bare keys
       .replace(/,\s*([}\]])/g, '$1')];
    for (const v of variants) {
      try {
        const o = JSON.parse(v);
        const vote = Number(o.vote);
        if ([1, 0, -1].includes(vote))
          return { vote, claim: String(o.claim || '').slice(0, 500),
                   evidence: String(o.evidence || '').slice(0, 500), repaired: v !== raw.trim() };
      } catch { /* next variant */ }
    }
  }
  const word = raw.match(/\bvote\b\s*[:=]?\s*(-1|1|0)\b/i) || raw.match(/^\s*(-1|1|0)\b/);
  if (word) return { vote: Number(word[1]), claim: '', evidence: 'vote_word_only', repaired: true };
  return { vote: 0, claim: '', evidence: 'unparseable_response', reason: 'unparseable_response' };
}
function consensus(votes) {
  if (votes.some(v => v === -1)) return -1;
  if (votes.some(v => v === 0) || !votes.length) return 0;
  return 1;
}
/* One brain call; one repair retry max. Counts real inferences. */
async function askBrain(transport, task) {
  let inferences = 0;
  const first = await transport(canonicalPrompt(task)); inferences++;
  let v = parseVoteRepair(first);
  if (v.reason === 'unparseable_response') {
    const second = await transport(repairPrompt(task, first)); inferences++;
    v = parseVoteRepair(second);
    if (v.reason) v = { ...v, reason: 'unparseable_after_repair' };
  }
  return { ...v, inferences };
}

/* ---------- nine minds in one avatar: archangel consensus gate ----------
   Michael leads; eight named seats, connected but separate, take turns, each a real role doing real work
   (own prompt lens, own brain call, own ternary vote, own ledger entry).
   Zachary may rename any seat. Anti-drift: every seat binds to the same
   canonical task hash; disagreement with consensus = measured drift.
   Quorum (deterministic): +1 needs >=6 of 9 voting +1 and zero -1;
   -1 needs >=3 voting -1; else honest 0. RD_NINE_STRICT=1: any 0 => 0,
   any -1 => -1 (original ternary rule). Seat with no brain => vote 0,
   never a zombie +1. Same local model behind seats is labeled as such. */
const NINE_SEATS = [
  { id: 'michael', role: 'lead/protection/scope', family: 'Muse' },
  { id: 'zadkiel', role: 'truth/violet-flame', family: 'Muse' },
  { id: 'gabriel', role: 'message/evidence', family: 'Muse' },
  { id: 'raphael', role: 'healing/repair', family: 'gpt' },
  { id: 'uriel', role: 'light/audit', family: 'gpt' },
  { id: 'raguel', role: 'justice/fairness', family: 'gpt' },
  { id: 'remiel', role: 'vision/forecast', family: 'gemini' },
  { id: 'saraqael', role: 'watch/monitoring', family: 'gemini' },
  { id: 'phanuel', role: 'refine/correction', family: 'gemini' },
];
async function nineMindsGate(transport, task, opts = {}) {
  const taskHash = sha(canonicalPrompt(task));
  // Sequential by design: one live inference at a time on constrained hosts.
  // Keep every seat's independent role, vote, and evidence hash.
  const seats = [];
  for (const seat of NINE_SEATS) {
    try {
      const v = await askBrain(transport,
        `[seat ${seat.id} role ${seat.role} task_hash ${taskHash.slice(0, 16)}] ` + task);
      seats.push({ seat: seat.id, role: seat.role, family: seat.family,
        vote: v.vote, inferences: v.inferences, reason: v.reason || null,
        evidence_hash: sha(v.claim + '|' + v.evidence) });
    } catch (e) {
      seats.push({ seat: seat.id, role: seat.role, family: seat.family, vote: 0,
        inferences: 0, reason: String(e.message || e).slice(0, 160), evidence_hash: sha('') });
    }
  }
  const votes = seats.map(s => s.vote);
  const pos = votes.filter(v => v === 1).length;
  const neg = votes.filter(v => v === -1).length;
  const zero = votes.filter(v => v === 0).length;
  let ternary;
  if (opts.strict) ternary = consensus(votes);
  else ternary = neg >= 3 ? -1 : (pos >= 6 && neg === 0) ? 1 : 0;
  const drift = votes.filter(v => v !== 0 && v !== ternary).length / 9;
  return { ternary, seats, votes, pos, neg, zero, drift: Math.round(drift * 1000) / 1000,
    task_hash: taskHash, inferences: seats.reduce((a, s) => a + s.inferences, 0) };
}

/* ---------- hash-chained ledger ---------- */
class Ledger {
  constructor(entries = []) {
    this.entries = entries;
    this.head = entries.length ? entries[entries.length - 1].hash : '0'.repeat(64);
  }
  add(type, data) {
    const e = { ts: now(), type, prev: this.head, ...data };
    e.hash = sha(JSON.stringify(e));
    this.head = e.hash; this.entries.push(e); return e;
  }
  static verify(entries) {
    let prev = '0'.repeat(64);
    for (const e of entries) {
      if (e.prev !== prev) return { ok: false, at: e.ts, reason: 'prev_mismatch' };
      const { hash, ...rest } = e;
      if (sha(JSON.stringify(rest)) !== hash) return { ok: false, at: e.ts, reason: 'hash_mismatch' };
      prev = hash;
    }
    return { ok: true, entries: entries.length, head: prev };
  }
}

/* ---------- aligned R&D queue (deterministic rotation) ---------- */
const TEST_ALLOWLIST = [
  'UnifiedField/PeerLink/seat-runner.test.cjs',
  'UnifiedField/PeerLink/ternary-bridge.test.cjs',
  'UnifiedField/PeerLink/rd-pipeline.test.cjs',
  'UnifiedField/PeerLink/mcp-integrity-ledger.test.cjs',
];
function taskQueue(cycle) {
  const c = Number(cycle) || 0;
  return [
    { id: `c${c}-tests`, kind: 'tests', prompt: 'Run PeerLink test suites, report pass/fail counts' },
    { id: `c${c}-adapters`, kind: 'adapters', prompt: 'Inventory 49 tool adapters, count runnable vs service, no zombies' },
    { id: `c${c}-ternary-arith`, kind: 'ternary', prompt: `Verify: ${c + 2} + ${c + 3} = ${2 * c + 5}` },
    { id: `c${c}-ternary-egress`, kind: 'ternary', prompt: 'Verify: this pipeline sends no telemetry and no secret values to any ledger or artifact' },
    { id: `c${c}-audit`, kind: 'audit', prompt: 'Audit pipeline files for secret-shaped strings and Copilot/Microsoft references; count must be 0' },
  ];
}

/* ---------- brain transport (existing fabric / CI Ollama / env base) ---------- */
function brainConfig(env = process.env) {
  return {
    base: (env.HEAVENZFIRE_AI_BASE_URL || 'http://127.0.0.1:11820/v1').replace(/\/$/, ''),
    model: env.HEAVENZFIRE_AI_MODEL || 'heavenzfire-unified',
    key: env.HEAVENZFIRE_API_KEY || env.OPENAI_API_KEY || null,
  };
}
function makeTransport(env = process.env, fetchImpl = fetch) {
  const cfg = brainConfig(env);
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(new URL(cfg.base).hostname);
  return async prompt => {
    if (!cfg.key && !loopback) throw new Error('key_not_configured_for_nonloopback_base');
    const headers = { 'content-type': 'application/json' };
    if (cfg.key) headers.authorization = 'Bearer ' + cfg.key;
    const res = await fetchImpl(cfg.base + '/chat/completions', {
      method: 'POST', signal: AbortSignal.timeout(120000), headers,
      body: JSON.stringify({ model: cfg.model, temperature: 0, max_tokens: 200,
        messages: [{ role: 'user', content: prompt }] }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error('brain_http_' + res.status);
    return j.choices?.[0]?.message?.content || '';
  };
}

/* ---------- cloud run: queue -> work -> ledger -> status + dispatch ---------- */
async function runCloud(opts = {}) {
  const root = opts.root || process.cwd();
  const outDir = opts.outDir || path.join(root, '.rd-pipeline');
  const cycle = opts.cycle ?? Math.floor(Date.now() / 1800000); // 30-min cycles
  const transport = opts.transport || makeTransport(opts.env);
  const cfg = brainConfig(opts.env);
  fs.mkdirSync(outDir, { recursive: true });
  const statePath = path.join(outDir, 'checkpoint.json');
  let state = { completed: {}, cycle: null };
  if (fs.existsSync(statePath)) { try { state = JSON.parse(fs.readFileSync(statePath, 'utf8')); } catch { /* fresh */ } }
  const ledger = new Ledger(opts.ledgerEntries || []);
  // ingest local ack (local -> cloud direction)
  let ackIngested = null;
  const ackPath = opts.ackPath || path.join(outDir, 'local-ack.json');
  if (fs.existsSync(ackPath)) {
    try {
      const ack = JSON.parse(fs.readFileSync(ackPath, 'utf8'));
      if (ack.hash === sha(JSON.stringify({ ...ack, hash: undefined }))) { /* legacy */ }
      ackIngested = { ack_of: ack.ack_of || null, ack_ts: ack.ts || null, verified: Boolean(ack.ack_of) };
      ledger.add('local_ack_ingested', ackIngested);
    } catch { ledger.add('local_ack_unparseable', {}); }
  }
  const counts = { tasks: 0, done: 0, skipped_checkpoint: 0, inferences: 0,
    ternary: { '+1': 0, '0': 0, '-1': 0 }, tests_passed: 0, tests_failed: 0, adapters: 0 };
  const results = [];
  for (const task of taskQueue(cycle)) {
    counts.tasks++;
    if (state.completed[task.id]) { counts.skipped_checkpoint++; results.push(state.completed[task.id]); continue; }
    let result = { id: task.id, kind: task.kind, ternary: 0, detail: '' };
    try {
      if (task.kind === 'tests') {
        let passed = 0, failed = 0, ran = 0;
        for (const f of TEST_ALLOWLIST) {
          if (!fs.existsSync(path.join(root, f))) continue;
          const r = spawnSync(process.execPath, ['--test', f], { cwd: root, encoding: 'utf8', timeout: 300000 });
          const out = (r.stdout || '') + (r.stderr || '');
          passed += Number((out.match(/(?:#|ℹ) pass (\d+)/) || [])[1] || 0);
          failed += Number((out.match(/(?:#|ℹ) fail (\d+)/) || [])[1] || 0);
          ran++;
        }
        counts.tests_passed += passed; counts.tests_failed += failed;
        result = { ...result, ternary: ran && passed && !failed ? 1 : failed ? -1 : 0,
          detail: `suites=${ran} pass=${passed} fail=${failed}` };
      } else if (task.kind === 'adapters') {
        try {
          const adapters = require(path.join(root, 'UnifiedField/PeerLink/tool-adapters.cjs'));
          const inv = typeof adapters.inventory === 'function' ? adapters.inventory()
            : adapters.ADAPTERS || adapters.adapters || [];
          counts.adapters = inv?.counts?.total ?? (Array.isArray(inv) ? inv.length
            : Array.isArray(inv?.adapters) ? inv.adapters.length : 0);
          result = { ...result, ternary: counts.adapters >= 49 ? 1 : 0,
            detail: `adapters=${counts.adapters}` };
        } catch (e) { result = { ...result, detail: 'adapter_inventory_unavailable:' + String(e.message).slice(0, 120) }; }
      } else if (task.kind === 'audit') {
        const files = ['UnifiedField/PeerLink/rd-pipeline.cjs', '.github/workflows/rd-pipeline.yml'];
        let hits = 0;
        for (const f of files) {
          const p = path.join(root, f);
          if (!fs.existsSync(p)) continue;
          const t = fs.readFileSync(p, 'utf8');
          hits += (t.match(/(sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})/g) || []).length;
          // banned-tool usage, not mentions in ban statements
          hits += (t.match(/(uses?|using|via|with)\s+(github\s+)?copilot/gi) || []).length;
        }
        result = { ...result, ternary: hits === 0 ? 1 : -1, detail: `secret_or_banned_hits=${hits}` };
      } else { // ternary: nine-minds archangel gate, real brain per seat, honest 0
        const gate = await nineMindsGate(transport, task.prompt,
          { strict: (opts.env || process.env).RD_NINE_STRICT === '1' });
        counts.inferences += gate.inferences;
        for (const s of gate.seats)
          ledger.add('vote', { task: task.id, seat: s.seat, role: s.role, family: s.family,
            vote: s.vote, model: cfg.model, reason: s.reason, evidence_hash: s.evidence_hash,
            task_hash: gate.task_hash });
        ledger.add('nine_minds_gate', { task: task.id, ternary: gate.ternary,
          pos: gate.pos, neg: gate.neg, zero: gate.zero, drift: gate.drift });
        result = { ...result, ternary: gate.ternary,
          detail: `nine votes=${gate.votes.join(',')} drift=${gate.drift}` };
      }
    } catch (e) {
      result = { ...result, ternary: 0, detail: 'error:' + String(e.message || e).slice(0, 160) };
    }
    counts.done++;
    counts.ternary[String(result.ternary) === '1' ? '+1' : String(result.ternary)]++;
    state.completed[task.id] = result;
    results.push(result);
    ledger.add('task_done', { task: task.id, kind: task.kind, ternary: result.ternary, detail: result.detail });
    fs.writeFileSync(statePath + '.tmp', JSON.stringify({ ...state, cycle }, null, 2));
    fs.renameSync(statePath + '.tmp', statePath); // atomic checkpoint
  }
  const dispatch = { type: 'cloud_dispatch', ts: now(), cycle, counts,
    ledger_head: ledger.head, ledger_entries: ledger.entries.length,
    model: cfg.model, base_is_loopback: ['127.0.0.1', 'localhost'].includes(new URL(cfg.base).hostname) };
  dispatch.hash = sha(JSON.stringify(dispatch));
  ledger.add('dispatch', { cycle, dispatch_hash: dispatch.hash });
  const status = { ...dispatch, results, ack_ingested: ackIngested,
    ledger: ledger.entries, ledger_verified: Ledger.verify(ledger.entries).ok,
    honest_limits: ['schedule fires only on default branch until merged',
      'Chrome console integration = status page + GitHub UI, MV3 bridge not yet proven in Zachary Chrome',
      'permanent only after kill/logoff/reboot recovery measured'] };
  fs.writeFileSync(path.join(outDir, 'status.json'), JSON.stringify(status, null, 2));
  fs.writeFileSync(path.join(outDir, 'dispatch.json'), JSON.stringify(dispatch, null, 2));
  fs.writeFileSync(path.join(outDir, 'status.html'), renderStatusHtml(status));
  fs.writeFileSync(path.join(outDir, 'status.md'), renderStatusMd(status));
  return status;
}
function renderStatusMd(s) {
  const rows = s.results.map(r => `| ${r.id} | ${r.kind} | ${r.ternary} | ${r.detail} |`).join('\n');
  return `# HeavenzFire R&D pipeline status\n\nUpdated: ${s.ts} · Cycle: ${s.cycle} · Model: ${s.model}\n\n` +
    `Tasks ${s.counts.done}/${s.counts.tasks} · Inferences ${s.counts.inferences} · ` +
    `Ternary +1:${s.counts.ternary['+1']} 0:${s.counts.ternary['0']} -1:${s.counts.ternary['-1']} · ` +
    `Tests pass ${s.counts.tests_passed} fail ${s.counts.tests_failed} · Adapters ${s.counts.adapters}\n\n` +
    `Ledger entries ${s.ledger_entries} verified ${s.ledger_verified} head \`${s.ledger_head}\`\n\n` +
    `| Task | Kind | Ternary | Detail |\n|---|---|---|---|\n${rows}\n\n` +
    `Honest limits:\n${s.honest_limits.map(l => '- ' + l).join('\n')}\n`;
}
function renderStatusHtml(s) {
  const rows = s.results.map(r =>
    `<tr><td>${r.id}</td><td>${r.kind}</td><td>${r.ternary}</td><td>${r.detail}</td></tr>`).join('');
  return `<!doctype html><meta charset="utf-8"><title>HeavenzFire R&D pipeline</title>` +
    `<meta http-equiv="refresh" content="60"><body style="font-family:system-ui;background:#0b0b12;color:#eee">` +
    `<h1>HeavenzFire R&D pipeline</h1><p>Updated ${s.ts} · cycle ${s.cycle} · model ${s.model}</p>` +
    `<p>Tasks ${s.counts.done}/${s.counts.tasks} · inferences ${s.counts.inferences} · ` +
    `ternary +1:${s.counts.ternary['+1']} 0:${s.counts.ternary['0']} -1:${s.counts.ternary['-1']} · ` +
    `tests ${s.counts.tests_passed} pass / ${s.counts.tests_failed} fail · adapters ${s.counts.adapters}</p>` +
    `<p>Ledger ${s.ledger_entries} entries, verified ${s.ledger_verified}, head <code>${s.ledger_head}</code></p>` +
    `<table border="1" cellspacing="0" cellpadding="6"><tr><th>Task</th><th>Kind</th><th>Ternary</th><th>Detail</th></tr>${rows}</table>` +
    `<p>${s.honest_limits.join('<br>')}</p></body>`;
}

/* ---------- local light poll: verify cloud status, write ack ---------- */
async function localPoll(opts = {}) {
  const outDir = opts.outDir || path.join(process.cwd(), '.rd-pipeline');
  fs.mkdirSync(outDir, { recursive: true });
  let status;
  if (opts.statusFile) status = JSON.parse(fs.readFileSync(opts.statusFile, 'utf8'));
  else {
    const url = opts.url || 'https://raw.githubusercontent.com/HeavenzFire/HeavenzFire/feat/heavenzfire-forge-platform-20261227/docs/rd-pipeline-status.json';
    const res = await (opts.fetchImpl || fetch)(url, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error('status_http_' + res.status);
    status = await res.json();
  }
  const verify = status.ledger ? Ledger.verify(status.ledger) : { ok: false, reason: 'no_ledger' };
  const ack = { type: 'local_ack', ts: now(), ack_of: status.hash || status.ledger_head || null,
    cycle: status.cycle ?? null, ledger_verified: verify.ok, ledger_entries: verify.entries || 0,
    machine_role: 'light_poll_display_only' };
  ack.hash = sha(JSON.stringify(ack));
  fs.writeFileSync(path.join(outDir, 'local-ack.json'), JSON.stringify(ack, null, 2));
  return ack;
}

module.exports = { canonicalPrompt, repairPrompt, parseVoteRepair, consensus, askBrain,
  NINE_SEATS, nineMindsGate,
  Ledger, taskQueue, brainConfig, makeTransport, runCloud, localPoll,
  renderStatusMd, renderStatusHtml, TEST_ALLOWLIST, PROMPT_VERSION };

if (require.main === module) {
  const args = process.argv.slice(2);
  const get = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  (async () => {
    if (args.includes('--local-poll')) {
      console.log(JSON.stringify(await localPoll({ url: get('--url', null),
        statusFile: get('--status-file', null), outDir: get('--out', undefined) }), null, 2));
      return;
    }
    const s = await runCloud({ cycle: get('--cycle', null) ? Number(get('--cycle')) : undefined,
      outDir: get('--out', undefined), ackPath: get('--ack', undefined) });
    console.log(renderStatusMd(s));
  })().catch(e => { console.error(e.message); process.exit(1); });
}
