import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const hash = value => createHash('sha256').update(value).digest('hex');
export function prepareLedgerEvidence(report, sourceSha) {
  if (!report || report.schema !== 'heavenzfire.sixteen-role-run-report.v1') throw new TypeError('unsupported_run_report');
  if (typeof sourceSha !== 'string' || !/^[a-f0-9]{40}$/.test(sourceSha)) throw new TypeError('source_sha_invalid');
  if (typeof report.runId !== 'string' || !report.runId) throw new TypeError('run_id_required');
  const receipts = (report.inferenceReceipts || []).map((r, index) => {
    const evidenceClass = r.evidenceClass === 'actual-local-provider' ? 'actual' : 'simulated';
    const status = r.status === 'success' ? 'succeeded' : 'failed';
    if (evidenceClass === 'actual' && status === 'succeeded' && !(typeof r.providerRequestId === 'string' && r.providerRequestId.trim())) {
      throw new TypeError('actual_provider_receipt_missing_request_id:' + r.workerId);
    }
    if (status === 'succeeded' && !/^[a-f0-9]{64}$/.test(r.responseSha256 || '')) throw new TypeError('successful_receipt_missing_response_hash');
    const canonical = {
      sequence: index + 1, workerId: r.workerId, roleId: r.roleId, provider: r.provider,
      model: r.providerModel || r.model, evidenceClass, status, providerRequestId: r.providerRequestId || null,
      startedAt: r.startedAt, completedAt: r.completedAt, durationMs: r.durationMs || 0,
      outputBytes: r.outputBytes || 0, responseSha256: r.responseSha256 || hash('failed:' + r.receiptId),
    };
    return { ...canonical, receiptSha256: hash(JSON.stringify(canonical)) };
  });
  return {
    schema: 'heavenzfire.owned-floor-evidence.v1',
    job: {
      localJobId: report.runId, idempotencyKey: report.runId, sourceSha,
      executionMode: report.endpoint && report.endpoint.includes('127.0.0.1') ? 'offline' : 'hybrid',
      state: report.qualityGate && report.qualityGate.passed ? 'succeeded' : 'failed',
      provider: receipts[0]?.provider || null, model: receipts[0]?.model || report.model || null,
      createdAt: report.startedAt, updatedAt: report.finishedAt || report.startedAt,
      executionStartedAt: report.startedAt, completedAt: report.finishedAt || report.startedAt,
    },
    receipts,
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [inputPath, outputPath, sourceSha] = process.argv.slice(2);
  if (!inputPath || !outputPath || !sourceSha) throw new Error('input_output_and_source_sha_required');
  const report = JSON.parse(await readFile(inputPath, 'utf8'));
  await writeFile(outputPath, JSON.stringify(prepareLedgerEvidence(report, sourceSha), null, 2) + '\n', { mode: 0o600 });
}
