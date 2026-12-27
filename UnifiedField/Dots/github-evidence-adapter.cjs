'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ENVELOPE_SCHEMA = 'heavenzfire.dots.github-dispatch.v1';
const DEFAULT_REF = 'hardbake/local-orchestrator-dots';
const HEX64 = /^[a-f0-9]{64}$/i;
const HEX40 = /^[a-f0-9]{40}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BEARER_TOKEN = /^[A-Za-z0-9\-._~+/]+=*$/;
const MAX_LEDGER_BYTES = 32 * 1024 * 1024;

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}
function isValidBearerToken(token) {
  return typeof token === 'string' && token.length >= 20 && token.length <= 4096 && BEARER_TOKEN.test(token);
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonical(value[key]);
    return out;
  }
  return value;
}
function canonicalJson(value) { return JSON.stringify(canonical(value)); }
function sha256(value) { return crypto.createHash('sha256').update(value).digest('hex'); }

function validateEnvelope(value, options = {}) {
  const now = Number(options.now ?? Date.now());
  const allowedWorkflows = options.workflowAllowlist || new Set();
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.schema !== ENVELOPE_SCHEMA) fail('dispatch_envelope_invalid');
  if (!UUID.test(value.taskId || '') || !UUID.test(value.idempotencyKey || '')) fail('dispatch_identity_invalid');
  if (!HEX64.test(value.inputDigest || '') || !HEX40.test(value.sourceCommit || '')) fail('dispatch_digest_invalid');
  if (typeof value.workflowId !== 'string' || !allowedWorkflows.has(value.workflowId)) fail('workflow_not_allowlisted');
  if (value.ref !== (options.allowedRef || DEFAULT_REF) || value.ref === 'main' || value.ref === 'master') fail('dispatch_ref_not_allowed');
  if (!Array.isArray(value.capabilities) || value.capabilities.length < 1 || value.capabilities.length > 16 ||
      !value.capabilities.every(item => typeof item === 'string' && /^[a-z][a-z0-9._-]{0,47}$/.test(item))) fail('dispatch_capabilities_invalid');
  if (!Number.isSafeInteger(value.expiresAt) || value.expiresAt <= now || value.expiresAt > now + 60 * 60 * 1000) fail('dispatch_expiry_invalid');
  return Object.freeze({
    schema: ENVELOPE_SCHEMA,
    taskId: value.taskId.toLowerCase(),
    idempotencyKey: value.idempotencyKey.toLowerCase(),
    inputDigest: value.inputDigest.toLowerCase(),
    sourceCommit: value.sourceCommit.toLowerCase(),
    workflowId: value.workflowId,
    ref: value.ref,
    capabilities: value.capabilities.slice(),
    expiresAt: value.expiresAt
  });
}

function createDispatchLedger(options = {}) {
  const filePath = path.resolve(String(options.filePath || ''));
  if (!options.filePath) fail('dispatch_ledger_path_required');
  const dispatches = new Map();
  const runs = new Map();
  let sequence = 0;
  let previousHash = '0'.repeat(64);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  function inspectLedger() {
    let stat;
    try { stat = fs.lstatSync(filePath); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    if (stat.isSymbolicLink() || !stat.isFile()) fail('dispatch_ledger_path_invalid');
    if (stat.size > MAX_LEDGER_BYTES) fail('dispatch_ledger_size_limit_exceeded');
    return stat;
  }
  function apply(event) {
    const p = event.payload;
    if (event.type === 'dispatch.reserved') {
      if (dispatches.has(p.idempotencyKey)) fail('dispatch_ledger_duplicate_reservation');
      dispatches.set(p.idempotencyKey, { ...p, state: 'reserved' });
    } else if (event.type === 'dispatch.updated') {
      const current = dispatches.get(p.idempotencyKey);
      if (!current || current.state !== 'reserved' || !['accepted', 'unknown', 'rejected'].includes(p.state)) fail('dispatch_ledger_transition_invalid');
      dispatches.set(p.idempotencyKey, { ...current, state: p.state, updatedAt: p.updatedAt, detail: p.detail || null });
    } else if (event.type === 'evidence.reconciled') {
      if (runs.has(p.runId)) fail('dispatch_ledger_duplicate_run');
      runs.set(p.runId, p);
    } else fail('dispatch_ledger_event_invalid');
  }
  function replay() {
    if (!inspectLedger()) return;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (raw && !raw.endsWith('\n')) fail('dispatch_ledger_torn_tail');
    for (const [index, line] of raw.split('\n').filter(Boolean).entries()) {
      let event;
      try { event = JSON.parse(line); } catch { fail('dispatch_ledger_invalid_json_' + (index + 1)); }
      const digest = sha256(canonicalJson({ sequence: event.sequence, previousHash: event.previousHash, type: event.type, payload: event.payload }));
      if (event.sequence !== sequence + 1 || event.previousHash !== previousHash || event.hash !== digest) fail('dispatch_ledger_integrity_failure');
      apply(event);
      sequence = event.sequence;
      previousHash = event.hash;
    }
  }
  function append(type, payload) {
    const existing = inspectLedger();
    const event = {
      sequence: sequence + 1,
      previousHash,
      type,
      payload,
      hash: sha256(canonicalJson({ sequence: sequence + 1, previousHash, type, payload }))
    };
    const line = Buffer.from(canonicalJson(event) + '\n', 'utf8');
    if ((existing ? existing.size : 0) + line.length > MAX_LEDGER_BYTES) fail('dispatch_ledger_size_limit_exceeded');
    const fd = fs.openSync(filePath, 'a', 0o600);
    try {
      let offset = 0;
      while (offset < line.length) offset += fs.writeSync(fd, line, offset, line.length - offset);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    apply(event);
    sequence = event.sequence;
    previousHash = event.hash;
    return event;
  }
  replay();

  function reserve(envelope) {
    const existing = dispatches.get(envelope.idempotencyKey);
    if (existing) return { created: false, record: { ...existing } };
    const record = {
      idempotencyKey: envelope.idempotencyKey,
      taskId: envelope.taskId,
      inputDigest: envelope.inputDigest,
      sourceCommit: envelope.sourceCommit,
      workflowId: envelope.workflowId,
      ref: envelope.ref,
      reservedAt: Date.now()
    };
    append('dispatch.reserved', record);
    return { created: true, record: { ...dispatches.get(envelope.idempotencyKey) } };
  }
  function update(idempotencyKey, state, detail) {
    const current = dispatches.get(idempotencyKey);
    if (!current) fail('dispatch_ledger_reservation_missing');
    if (current.state !== 'reserved') return { ...current };
    append('dispatch.updated', { idempotencyKey, state, detail: detail ? String(detail).slice(0, 240) : null, updatedAt: Date.now() });
    return { ...dispatches.get(idempotencyKey) };
  }
  function recordEvidence(value) {
    if (runs.has(value.runId)) return { created: false, record: { ...runs.get(value.runId) } };
    append('evidence.reconciled', value);
    return { created: true, record: { ...runs.get(value.runId) } };
  }
  return Object.freeze({
    reserve,
    update,
    recordEvidence,
    getDispatch: key => dispatches.has(key) ? { ...dispatches.get(key) } : null,
    getRun: id => runs.has(id) ? { ...runs.get(id) } : null,
    status: () => ({ sequence, headHash: previousHash, dispatchCount: dispatches.size, reconciledRunCount: runs.size })
  });
}

function createGithubApiEvidenceVerifier(options = {}) {
  const repository = options.repository || 'HeavenzFire/HeavenzFire';
  const credentialProvider = options.credentialProvider;
  const transport = options.transport;
  const now = typeof options.now === 'function' ? options.now : Date.now;
  if (typeof credentialProvider !== 'function' || typeof transport !== 'function') {
    return async () => false;
  }
  return async (evidence, envelope) => {
    let token;
    try {
      token = await credentialProvider();
      if (!isValidBearerToken(token)) return false;
      const headers = { authorization: 'Bearer ' + token, accept: 'application/vnd.github+json' };
      const runResponse = await transport({
        method: 'GET',
        path: '/repos/' + repository + '/actions/runs/' + encodeURIComponent(String(evidence.runId)),
        headers
      });
      if (!runResponse || runResponse.status !== 200 || !runResponse.body) return false;
      const run = runResponse.body;
      const expectedPath = '.github/workflows/' + envelope.workflowId + '@refs/heads/' + envelope.ref;
      if (run.id !== evidence.runId || run.event !== 'workflow_dispatch' ||
          run.path !== expectedPath || run.head_branch !== envelope.ref ||
          run.head_sha !== envelope.sourceCommit || run.status !== 'completed' ||
          run.conclusion !== 'success') return false;

      const artifactsResponse = await transport({
        method: 'GET',
        path: '/repos/' + repository + '/actions/runs/' + encodeURIComponent(String(evidence.runId)) + '/artifacts?per_page=100',
        headers
      });
      if (!artifactsResponse || artifactsResponse.status !== 200 || !artifactsResponse.body ||
          !Array.isArray(artifactsResponse.body.artifacts)) return false;
      const expectedName = 'dots-evidence-' + envelope.taskId + '-' + envelope.idempotencyKey;
      const artifact = artifactsResponse.body.artifacts.find(item => item && item.id === evidence.artifactId);
      if (!artifact || artifact.name !== expectedName || evidence.artifactName !== expectedName ||
          artifact.expired !== false) return false;
      const digest = String(artifact.digest || '').replace(/^sha256:/i, '').toLowerCase();
      const expectedDigest = String(evidence.artifactDigest || '').replace(/^sha256:/i, '').toLowerCase();
      const expiresAt = Date.parse(artifact.expires_at || '');
      return HEX64.test(digest) && digest === expectedDigest &&
        Number.isFinite(expiresAt) && expiresAt > now() &&
        Math.abs(expiresAt - evidence.artifactExpiresAt) <= 1000;
    } catch {
      return false;
    } finally { token = null; }
  };
}

function createGithubEvidenceAdapter(options = {}) {
  const enabled = options.enabled === true;
  const workflowAllowlist = new Set(options.workflowAllowlist || []);
  const allowedRef = options.allowedRef || DEFAULT_REF;
  const ledger = options.ledger;
  const credentialProvider = options.credentialProvider;
  const transport = options.transport;
  const evidenceVerifier = options.evidenceVerifier;
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const maxClockSkewMs = Math.max(1000, Math.min(Number(options.maxClockSkewMs || 30000), 120000));

  async function dispatch(input) {
    if (!enabled) return { status: 'disabled', reason: 'github_dispatch_disabled' };
    const envelope = validateEnvelope(input, { now: now(), workflowAllowlist, allowedRef });
    if (!ledger || typeof ledger.reserve !== 'function' || typeof ledger.update !== 'function') fail('dispatch_ledger_required');
    if (typeof credentialProvider !== 'function' || typeof transport !== 'function') fail('github_transport_not_configured');
    const reservation = ledger.reserve(envelope);
    if (!reservation.created) return { status: 'duplicate', dispatch: reservation.record };
    let token;
    try {
      token = await credentialProvider();
      if (!isValidBearerToken(token)) fail('github_credential_unavailable');
      const response = await transport({
        method: 'POST',
        path: '/actions/workflows/' + encodeURIComponent(envelope.workflowId) + '/dispatches',
        headers: { authorization: 'Bearer ' + token, accept: 'application/vnd.github+json' },
        body: {
          ref: envelope.ref,
          inputs: {
            task_id: envelope.taskId,
            task_digest: envelope.inputDigest,
            source_commit: envelope.sourceCommit,
            idempotency_key: envelope.idempotencyKey,
            capabilities: envelope.capabilities.join(',')
          }
        }
      });
      const state = response && response.status === 204 ? 'accepted' : 'rejected';
      const record = ledger.update(envelope.idempotencyKey, state, response && response.status ? 'http_' + response.status : 'invalid_response');
      return { status: state, dispatch: record };
    } catch (error) {
      const safeCode = typeof error.code === 'string' && /^[a-z0-9._-]{1,80}$/i.test(error.code) ? error.code : 'transport_error';
      const record = ledger.update(envelope.idempotencyKey, 'unknown', safeCode);
      return { status: 'unknown', reason: 'dispatch_outcome_unknown_no_automatic_retry', dispatch: record };
    } finally { token = null; }
  }

  async function reconcile(input, evidence, lease) {
    if (!enabled) return { status: 'abstain', reason: 'github_reconciliation_disabled' };
    const envelope = validateEnvelope(input, { now: now(), workflowAllowlist, allowedRef });
    if (typeof evidenceVerifier !== 'function') return { status: 'abstain', reason: 'trusted_github_evidence_verifier_missing' };
    let verified = false;
    try { verified = await evidenceVerifier(evidence, envelope); } catch { verified = false; }
    if (verified !== true) return { status: 'abstain', reason: 'github_api_evidence_not_verified' };
    if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) return { status: 'reject', reason: 'evidence_invalid' };
    if (evidence.partialAcknowledgement === true || evidence.runStatus !== 'completed') return { status: 'abstain', reason: 'workflow_run_incomplete_or_partial_ack' };
    if (evidence.taskId !== envelope.taskId || evidence.idempotencyKey !== envelope.idempotencyKey ||
        evidence.inputDigest !== envelope.inputDigest || evidence.workflowId !== envelope.workflowId ||
        evidence.ref !== envelope.ref || evidence.headSha !== envelope.sourceCommit) return { status: 'reject', reason: 'task_or_branch_binding_mismatch' };
    const expectedArtifactName = 'dots-evidence-' + envelope.taskId + '-' + envelope.idempotencyKey;
    if (!Number.isSafeInteger(evidence.runId) || evidence.runId < 1 ||
        evidence.conclusion !== 'success' || !Number.isSafeInteger(evidence.artifactId) || evidence.artifactId < 1 ||
        evidence.artifactName !== expectedArtifactName ||
        !HEX64.test(String(evidence.artifactDigest || '').replace(/^sha256:/i, ''))) return { status: 'abstain', reason: 'workflow_or_artifact_evidence_incomplete' };
    if (!Number.isSafeInteger(evidence.artifactExpiresAt) || evidence.artifactExpiresAt <= now()) return { status: 'abstain', reason: 'artifact_expired_or_expiry_missing' };
    if (!Number.isSafeInteger(evidence.issuedAt) || Math.abs(now() - evidence.issuedAt) > maxClockSkewMs) return { status: 'abstain', reason: 'evidence_clock_skew_exceeded' };
    if (!lease || lease.status !== 'leased' || lease.workerId !== evidence.workerId ||
        lease.leaseGeneration !== evidence.leaseGeneration || !Number.isSafeInteger(lease.leaseUntil) || lease.leaseUntil <= now()) {
      return { status: 'abstain', reason: 'lease_expired_or_fencing_mismatch' };
    }
    if (!ledger || typeof ledger.recordEvidence !== 'function' || typeof ledger.getDispatch !== 'function') fail('dispatch_ledger_required');
    const dispatch = ledger.getDispatch(envelope.idempotencyKey);
    if (!dispatch || dispatch.state !== 'accepted' || dispatch.taskId !== envelope.taskId || dispatch.inputDigest !== envelope.inputDigest) {
      return { status: 'abstain', reason: 'accepted_dispatch_record_missing' };
    }
    const record = {
      runId: evidence.runId,
      taskId: envelope.taskId,
      inputDigest: envelope.inputDigest,
      sourceCommit: envelope.sourceCommit,
      workflowId: envelope.workflowId,
      ref: envelope.ref,
      artifactId: evidence.artifactId,
      artifactDigest: String(evidence.artifactDigest).replace(/^sha256:/i, '').toLowerCase(),
      workerId: evidence.workerId,
      leaseGeneration: evidence.leaseGeneration,
      reconciledAt: now()
    };
    const stored = ledger.recordEvidence(record);
    if (!stored.created) return { status: 'abstain', reason: 'duplicate_workflow_run_delivery', evidence: stored.record };
    return { status: 'reconciled', evidence: stored.record };
  }

  return Object.freeze({ dispatch, reconcile, enabled, workflowAllowlist: [...workflowAllowlist], allowedRef });
}

module.exports = {
  ENVELOPE_SCHEMA,
  DEFAULT_REF,
  validateEnvelope,
  createDispatchLedger,
  createGithubApiEvidenceVerifier,
  createGithubEvidenceAdapter
};
