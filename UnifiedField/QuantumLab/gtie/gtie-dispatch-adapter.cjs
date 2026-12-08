'use strict';

// Converts existing sixteen-role progress events into auditable dispatch records.
// It deliberately does not infer worker or GTIE lane identity.
const TERMINAL = Object.freeze({
  role_completed: 'completed',
  role_review_required: 'review_required',
  role_failed: 'failed',
  role_blocked: 'blocked'
});

function validTimestamp(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

class DispatchAdapter {
  constructor() {
    this.starts = new Map();
    this.records = [];
    this.errors = [];
  }

  ingest(event) {
    if (!event || typeof event !== 'object' || Array.isArray(event)) {
      return this.reject('invalid_event');
    }
    const type = event.type;
    // Run-level and repair-progress events are outside this adapter's role lifecycle.
    // Ignore them before validating role-only fields such as roleId.
    if (type !== 'role_started' && !Object.prototype.hasOwnProperty.call(TERMINAL, type)) {
      return { accepted: false, ignored: true, reason: 'untracked_event_type' };
    }

    const { runId, roleId, at } = event;
    if (typeof runId !== 'string' || !runId.trim() || runId.length > 128 ||
        typeof roleId !== 'string' || !roleId.trim() || roleId.length > 80 ||
        !validTimestamp(at)) {
      return this.reject('missing_or_invalid_identity_or_timestamp');
    }

    const key = runId + ':' + roleId;
    if (type === 'role_started') {
      if (this.starts.has(key)) return this.reject('duplicate_role_start');
      this.starts.set(key, {
        runId, roleId, startedAt: at,
        model: typeof event.model === 'string' ? event.model : null
      });
      return { accepted: true, pending: true };
    }

    const status = TERMINAL[type];
    const start = this.starts.get(key) || null;
    const startMs = start ? Date.parse(start.startedAt) : null;
    const finishMs = Date.parse(at);
    if (start && finishMs < startMs) return this.reject('terminal_before_start');

    const record = Object.freeze({
      schema: 'heavenzfire.dispatch-record.v1',
      runId, roleId, status,
      model: start && start.model || (typeof event.model === 'string' ? event.model : null),
      startedAt: start ? start.startedAt : null,
      finishedAt: at,
      elapsedMs: start ? finishMs - startMs : null,
      modelReportedDurationMs: Number.isFinite(event.durationMs) && event.durationMs >= 0 ? event.durationMs : null,
      workerId: null,
      laneId: null,
      identitySemantics: 'role identity only; no worker or lane mapping asserted'
    });
    this.records.push(record);
    if (start) this.starts.delete(key);
    return { accepted: true, record };
  }

  reject(reason) {
    this.errors.push(reason);
    return { accepted: false, reason };
  }

  snapshot() {
    return Object.freeze({
      schema: 'heavenzfire.dispatch-adapter-snapshot.v1',
      records: this.records.slice(),
      pendingStarts: this.starts.size,
      rejectedEvents: this.errors.length,
      errors: this.errors.slice(),
      laneSpecificLoadAvailable: false,
      workerIdentityAvailable: false
    });
  }
}

module.exports = { DispatchAdapter, TERMINAL };
