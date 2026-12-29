import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const sha = value => createHash('sha256').update(value).digest('hex');
const uuid = value => {
  const h = sha(value).slice(0, 32).split('');
  h[12] = '5';
  h[16] = ((parseInt(h[16], 16) & 3) | 8).toString(16);
  const s = h.join('');
  return s.slice(0, 8) + '-' + s.slice(8, 12) + '-' + s.slice(12, 16) + '-' + s.slice(16, 20) + '-' + s.slice(20);
};
const required = (v, name) => {
  if (typeof v !== 'string' || !v.trim()) throw new TypeError(name + '_required');
  return v;
};
const validSha = v => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
const iso = v => {
  const d = new Date(v);
  if (!Number.isFinite(d.getTime())) throw new TypeError('invalid_timestamp');
  return d.toISOString();
};

export function normalizeEvidence(input, ownerId) {
  if (!input || input.schema !== 'heavenzfire.owned-floor-evidence.v1') throw new TypeError('unsupported_evidence_schema');
  const job = input.job || {};
  required(job.localJobId, 'local_job_id');
  required(job.idempotencyKey, 'idempotency_key');
  if (!validSha(job.sourceSha)) throw new TypeError('source_sha_invalid');
  const owner_id = required(ownerId, 'owner_id');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(owner_id)) throw new TypeError('owner_id_invalid');
  const jobId = uuid(owner_id + ':' + job.idempotencyKey);
  const createdAt = iso(job.createdAt);
  const updatedAt = iso(job.updatedAt || job.createdAt);
  const receipts = Array.isArray(input.receipts) ? input.receipts : [];
  const jobRow = {
    id: jobId, owner_id, local_job_id: job.localJobId, idempotency_key: job.idempotencyKey, source_sha: job.sourceSha,
    execution_mode: job.executionMode || 'hybrid', state: job.state || 'succeeded',
    provider: job.provider || null, model: job.model || null, created_at: createdAt,
    updated_at: updatedAt, execution_started_at: job.executionStartedAt ? iso(job.executionStartedAt) : null,
    completed_at: job.completedAt ? iso(job.completedAt) : updatedAt,
    evidence_source: 'github-actions',
  };
  const rows = receipts.map((r, i) => {
    if (!r || !Number.isInteger(r.sequence) || r.sequence < 1) throw new TypeError('receipt_sequence_invalid');
    if (!['actual', 'simulated'].includes(r.evidenceClass)) throw new TypeError('receipt_evidence_class_invalid');
    if (!['succeeded', 'failed', 'abstained'].includes(r.status)) throw new TypeError('receipt_status_invalid');
    if (r.evidenceClass === 'actual') required(r.providerRequestId, 'actual_provider_request_id');
    if (!/^[a-f0-9]{64}$/.test(r.responseSha256 || '') || !/^[a-f0-9]{64}$/.test(r.receiptSha256 || '')) throw new TypeError('receipt_hash_invalid');
    const started = iso(r.startedAt), completed = iso(r.completedAt);
    return {
      id: uuid(jobId + ':' + r.sequence), job_id: jobId, owner_id,
      inference_sequence: r.sequence, provider: required(r.provider, 'provider'),
      model: required(r.model, 'model'), execution_mode: jobRow.execution_mode,
      evidence_class: r.evidenceClass, status: r.status, provider_request_id: r.providerRequestId || null,
      started_at: started, completed_at: completed, duration_ms: Math.max(0, Math.trunc(r.durationMs || 0)),
      output_bytes: Math.max(0, Math.trunc(r.outputBytes || 0)),
      response_sha256: r.responseSha256, receipt_sha256: r.receiptSha256,
    };
  });
  return { jobRow, receiptRows: rows, expectedCount: rows.length };
}

export async function syncEvidence(input, env, fetchImpl = fetch) {
  const base = required(env.SUPABASE_URL, 'supabase_url').replace(/\/$/, '');
  const parsedBase = new URL(base);
  if (parsedBase.protocol !== 'https:' || parsedBase.username || parsedBase.password) throw new TypeError('supabase_url_must_be_https');
  const key = required(env.SUPABASE_SERVICE_ROLE_KEY, 'supabase_service_role_key');
  const owner = required(env.SUPABASE_OWNER_ID, 'supabase_owner_id');
  const { jobRow, receiptRows, expectedCount } = normalizeEvidence(input, owner);
  const headers = { apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json', prefer: 'return=minimal' };
  const call = async (path, init = {}) => {
    const response = await fetchImpl(base + '/rest/v1/' + path, { ...init, headers: { ...headers, ...(init.headers || {}) } });
    if (!response.ok) throw new Error('supabase_http_' + response.status);
    return response;
  };
  await call('hf_jobs?on_conflict=owner_id,idempotency_key', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(jobRow) });
  const jobRead = await call('hf_jobs?id=eq.' + jobRow.id + '&owner_id=eq.' + owner + '&select=id,state,source_sha');
  const jobRows = await jobRead.json();
  if (!Array.isArray(jobRows) || jobRows.length !== 1 || jobRows[0].id !== jobRow.id || jobRows[0].source_sha !== jobRow.source_sha) throw new Error('ledger_job_readback_mismatch');
  if (receiptRows.length) {
    await call('hf_inference_receipts?on_conflict=job_id,inference_sequence', {
      method: 'POST', headers: { prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(receiptRows),
    });
  }
  const read = await call('hf_inference_receipts?job_id=eq.' + jobRow.id + '&owner_id=eq.' + owner + '&select=id,inference_sequence,receipt_sha256,evidence_class,status');
  const rows = await read.json();
  if (!Array.isArray(rows) || rows.length !== expectedCount) throw new Error('ledger_readback_count_mismatch');
  const expected = new Map(receiptRows.map(r => [r.inference_sequence, r.receipt_sha256]));
  for (const row of rows) if (expected.get(row.inference_sequence) !== row.receipt_sha256) throw new Error('ledger_readback_hash_mismatch');
  return { jobId: jobRow.id, written: expectedCount, readBack: rows.length, actualReceipts: rows.filter(r => r.evidence_class === 'actual' && r.status === 'succeeded').length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const file = process.argv[2];
  if (!file) throw new Error('evidence_file_required');
  const input = JSON.parse(await readFile(file, 'utf8'));
  const result = await syncEvidence(input, process.env);
  process.stdout.write(JSON.stringify(result) + '\n');
}
