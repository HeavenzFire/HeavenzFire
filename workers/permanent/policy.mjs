export const DEFAULT_CONTROL_PLANE = 'http://127.0.0.1:8765';
export const TASK_SCHEMA = 'heavenzfire.worker-task.v1';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

export function normalizeOrigin(value) {
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash) throw new Error('origin_must_not_contain_credentials_query_or_fragment');
  return url.origin;
}
export function assertOwnedOrigin(requestOrigin, allowedOrigins) {
  if (!Array.isArray(allowedOrigins) || allowedOrigins.length === 0) throw new Error('owned_origin_allowlist_required');
  const requested = normalizeOrigin(requestOrigin);
  if (!new Set(allowedOrigins.map(normalizeOrigin)).has(requested)) throw new Error('origin_not_owned_or_not_allowlisted');
  return requested;
}
export function assertLoopbackControlPlane(value = DEFAULT_CONTROL_PLANE) {
  const url = new URL(value);
  if (url.protocol !== 'http:' || !LOOPBACK_HOSTS.has(url.hostname.toLowerCase()) || url.port !== '8765' || url.pathname !== '/' || url.username || url.password || url.search || url.hash) throw new Error('control_plane_must_be_http_loopback_port_8765');
  return url.origin;
}
export function validateTaskEnvelope(task, { workerId, now = Date.now(), maxPayloadBytes = 65536, approvedGrantIds = [] } = {}) {
  if (!task || typeof task !== 'object' || Array.isArray(task)) throw new Error('task_must_be_object');
  if (task.schemaVersion !== 1 || task.schema !== TASK_SCHEMA) throw new Error('unsupported_task_schema');
  for (const key of ['taskId','idempotencyKey','taskType','issuerWorkerId','targetWorkerId','capabilityGrantId','approvalRef','issuedAt','expiresAt']) {
    if (typeof task[key] !== 'string' || !task[key].trim()) throw new Error('missing_' + key);
  }
  if (task.targetWorkerId !== workerId) throw new Error('wrong_target_worker');
  const issuedAt = Date.parse(task.issuedAt), expiresAt = Date.parse(task.expiresAt);
  if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) || expiresAt <= issuedAt) throw new Error('invalid_task_time_window');
  if (issuedAt > now + 30000 || expiresAt <= now) throw new Error('task_not_current');
  if (!approvedGrantIds.includes(task.capabilityGrantId)) throw new Error('capability_grant_not_approved');
  if (!task.payload || typeof task.payload !== 'object' || Array.isArray(task.payload)) throw new Error('payload_must_be_typed_data_object');
  if (new TextEncoder().encode(JSON.stringify(task.payload)).byteLength > maxPayloadBytes) throw new Error('task_payload_too_large');
  if (['command','script','shell'].some(key => Object.hasOwn(task.payload, key))) throw new Error('executable_payload_fields_forbidden');
  return Object.freeze({ taskId: task.taskId, idempotencyKey: task.idempotencyKey, taskType: task.taskType, capabilityGrantId: task.capabilityGrantId, approvalRef: task.approvalRef });
}
export function canWake({ hasEligibleTask, killSwitch = false, grantValid = true, leaseExpired = false }) {
  if (killSwitch || !grantValid) return false;
  return Boolean(hasEligibleTask || leaseExpired);
}
export function nextPollDelayMs(attempt, { baseMs = 1000, maxMs = 60000, jitter = 0.2, random = Math.random } = {}) {
  if (!Number.isInteger(attempt) || attempt < 0) throw new Error('attempt_must_be_nonnegative_integer');
  if (!Number.isFinite(baseMs) || baseMs < 1 || !Number.isFinite(maxMs) || maxMs < baseMs || !Number.isFinite(jitter) || jitter < 0 || jitter > 1) throw new Error('invalid_backoff_configuration');
  return Math.round(Math.min(maxMs, baseMs * (2 ** Math.min(attempt, 30))) * (1 - jitter + 2 * jitter * random()));
}
export function createWorkerIdentity({ workerId, publicKeyFingerprint, substrate }) {
  if (![workerId, publicKeyFingerprint, substrate].every(v => typeof v === 'string' && v.trim())) throw new Error('worker_identity_fields_required');
  return Object.freeze({ workerId, publicKeyFingerprint, substrate });
}
