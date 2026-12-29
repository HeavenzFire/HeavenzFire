'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');

const SCHEMA = 'heavenzfire.queue-drain.receipt.v1';
const ACTIVE = new Set(['queued', 'pending', 'in_progress', 'requested', 'waiting']);
const PRIORITY = { P0: 0, P1: 1, P2: 2 };

function canonical(value) {
  if (value === null || typeof value !== 'object') {
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new TypeError('non_json_value');
    return encoded;
  }
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}
function sha256(value) {
  return crypto.createHash('sha256').update(canonical(value), 'utf8').digest('hex');
}
function classify(run) {
  const label = [run.name, run.display_title, run.path, run.workflow_name].filter(Boolean).join(' ').toLowerCase();
  if (/(launch|cascade|sweep)/.test(label)) return 'P0';
  if (/(native|dots)/.test(label)) return 'P1';
  return 'P2';
}
function normalizeRun(run, now, staleMs) {
  if (!run || !Number.isSafeInteger(Number(run.id)) || !ACTIVE.has(run.status)) return null;
  const created = Date.parse(run.created_at);
  const updated = Date.parse(run.updated_at || run.created_at);
  if (!Number.isFinite(created) || !Number.isFinite(updated)) throw new TypeError('run_timestamp_invalid:' + run.id);
  const ageMs = Math.max(0, now - updated);
  return {
    id: Number(run.id),
    name: String(run.name || run.display_title || 'unnamed'),
    workflowPath: String(run.path || ''),
    branch: String(run.head_branch || ''),
    status: run.status,
    priority: classify(run),
    createdAt: new Date(created).toISOString(),
    updatedAt: new Date(updated).toISOString(),
    ageMs,
    stale: ageMs > staleMs,
    htmlUrl: typeof run.html_url === 'string' ? run.html_url : null
  };
}
function sortRuns(a, b) {
  return PRIORITY[a.priority] - PRIORITY[b.priority] ||
    a.updatedAt.localeCompare(b.updatedAt) ||
    a.createdAt.localeCompare(b.createdAt) ||
    a.id - b.id;
}
function summarize(runs) {
  const summary = { total: runs.length, stale: 0, byPriority: { P0: 0, P1: 0, P2: 0 }, byStatus: {} };
  for (const run of runs) {
    summary.byPriority[run.priority]++;
    summary.byStatus[run.status] = (summary.byStatus[run.status] || 0) + 1;
    if (run.stale) summary.stale++;
  }
  return summary;
}
function createReceipt(runs, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const staleMs = Number.isFinite(options.staleMs) ? options.staleMs : 12 * 60 * 60 * 1000;
  const normalized = runs.map(run => normalizeRun(run, now, staleMs)).filter(Boolean).sort(sortRuns);
  const payload = {
    schema: SCHEMA,
    generatedAt: new Date(now).toISOString(),
    source: { provider: 'github-actions-rest', repository: options.repository || 'unknown', branch: options.branch || null },
    staleAfterMs: staleMs,
    summary: summarize(normalized),
    runs: normalized
  };
  return { ...payload, integrity: { sha256: sha256(payload) } };
}
function validateReceipt(receipt, options = {}) {
  const errors = [];
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) return { valid: false, errors: ['receipt_shape_invalid'] };
  if (receipt.schema !== SCHEMA) errors.push('schema_invalid');
  if (typeof receipt.generatedAt !== 'string' || !Number.isFinite(Date.parse(receipt.generatedAt)) || new Date(Date.parse(receipt.generatedAt)).toISOString() !== receipt.generatedAt) errors.push('generated_at_invalid');
  if (!receipt.source || typeof receipt.source.repository !== 'string' || !receipt.source.repository) errors.push('source_invalid');
  if (!Array.isArray(receipt.runs) || !receipt.summary || typeof receipt.summary !== 'object') errors.push('receipt_payload_invalid');
  const { integrity, ...payload } = receipt;
  if (!integrity || !/^[a-f0-9]{64}$/.test(integrity.sha256 || '')) errors.push('sha256_missing_or_malformed');
  else if (sha256(payload) !== integrity.sha256) errors.push('sha256_mismatch');
  if (Array.isArray(receipt.runs)) {
    const ids = new Set();
    for (const run of receipt.runs) {
      if (!run || !Number.isSafeInteger(run.id) || ids.has(run.id)) errors.push('run_id_invalid_or_duplicate');
      else ids.add(run.id);
      if (!run || !['P0', 'P1', 'P2'].includes(run.priority) || !ACTIVE.has(run.status) || typeof run.stale !== 'boolean') errors.push('run_record_invalid');
    }
    const sorted = [...receipt.runs].sort(sortRuns);
    if (canonical(sorted) !== canonical(receipt.runs)) errors.push('run_order_not_deterministic');
    if (canonical(summarize(receipt.runs)) !== canonical(receipt.summary)) errors.push('summary_mismatch');
  }
  let signatureVerified = false;
  if (integrity && integrity.signature !== undefined) {
    const sig = integrity.signature;
    if (!sig || sig.algorithm !== 'Ed25519' || typeof sig.value !== 'string') errors.push('signature_shape_invalid');
    else if (!options.publicKey) errors.push('signature_public_key_required');
    else {
      try {
        const key = options.publicKey && options.publicKey.type === 'public' ? options.publicKey : crypto.createPublicKey(options.publicKey);
        const signedPayload = { ...payload, integrity: { sha256: integrity.sha256 } };
        const bytes = Buffer.from(sig.value, 'base64');
        signatureVerified = bytes.length === 64 && crypto.verify(null, Buffer.from(canonical(signedPayload)), key, bytes);
        if (!signatureVerified) errors.push('signature_invalid');
      } catch { errors.push('signature_invalid'); }
    }
  }
  return { valid: errors.length === 0, errors, signaturePresent: !!(integrity && integrity.signature), signatureVerified };
}
async function fetchRuns(repository, branch) {
  const [owner, name] = repository.split('/');
  if (!owner || !name || repository.split('/').length !== 2) throw new Error('invalid_repository');
  let url = new URL(`https://api.github.com/repos/${owner}/${name}/actions/runs`);
  url.searchParams.set('branch', branch);
  url.searchParams.set('per_page', '100');
  const all = [];
  for (let page = 0; page < 10 && url; page++) {
    const response = await fetch(url, { headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' } });
    if (!response.ok) throw new Error('github_http_' + response.status);
    const data = await response.json();
    if (!Array.isArray(data.workflow_runs)) throw new Error('github_response_shape_invalid');
    all.push(...data.workflow_runs);
    const link = response.headers.get('link') || '';
    const next = link.split(',').map(part => part.trim()).find(part => /rel="next"/.test(part));
    url = next ? new URL(next.slice(next.indexOf('<') + 1, next.indexOf('>'))) : null;
  }
  return all;
}
function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith('--') || i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error('usage_invalid');
    args[key.slice(2)] = argv[++i];
  }
  return args;
}
async function main(argv) {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      process.stdout.write('Usage: node queue-drain.cjs --repo owner/name --branch branch [--output file] [--input runs.json] [--now ISO]\n       node queue-drain.cjs --verify receipt.json [--public-key key.pem]\n');
      return 0;
    }
    if (args.verify) {
      const receipt = JSON.parse(fs.readFileSync(args.verify, 'utf8'));
      const result = validateReceipt(receipt, args['public-key'] ? { publicKey: fs.readFileSync(args['public-key'], 'utf8') } : {});
      process.stdout.write(JSON.stringify(result) + '\n');
      return result.valid ? 0 : 3;
    }
    if (!args.repo || !args.branch) throw new Error('usage_requires_repo_and_branch');
    const now = args.now ? Date.parse(args.now) : Date.now();
    if (!Number.isFinite(now)) throw new Error('now_invalid');
    const rawRuns = args.input ? JSON.parse(fs.readFileSync(args.input, 'utf8')) : await fetchRuns(args.repo, args.branch);
    const runs = Array.isArray(rawRuns) ? rawRuns : rawRuns.workflow_runs;
    if (!Array.isArray(runs)) throw new Error('input_must_be_run_array_or_workflow_runs');
    const receipt = createReceipt(runs, { now, repository: args.repo, branch: args.branch });
    const output = JSON.stringify(receipt, null, 2) + '\n';
    if (args.output) fs.writeFileSync(args.output, output, { flag: 'w', mode: 0o600 });
    process.stdout.write(output);
    return receipt.summary.stale > 0 ? 1 : 0;
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    return error.message === 'usage_invalid' || String(error.message).startsWith('usage_') ? 2 : 2;
  }
}
if (require.main === module) main(process.argv.slice(2)).then(code => { process.exitCode = code; });
module.exports = { SCHEMA, ACTIVE, canonical, sha256, classify, normalizeRun, sortRuns, summarize, createReceipt, validateReceipt, fetchRuns, parseArgs, main };
