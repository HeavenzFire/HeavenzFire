'use strict';

const STATUS_VALUES = new Set([
  'reported', 'evidence_pending', 'under_review', 'finding_issued',
  'remedy_proposed', 'remedy_authorized', 'payment_pending', 'paid_verified',
  'not_substantiated', 'referred', 'appeal_pending', 'withdrawn', 'closed'
]);

function validateFamilyRecoveryCase(record) {
  const errors = [];
  const add = message => errors.push(message);
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return ['case must be an object'];
  }

  if (typeof record.case_id !== 'string' || !/^[a-f0-9]{32}$/.test(record.case_id)) {
    add('case_id must be a 32-character lowercase hexadecimal opaque token');
  }
  if (!STATUS_VALUES.has(record.status)) add('status is not in the supported vocabulary');
  if (!Array.isArray(record.events) || record.events.length === 0) {
    add('events must be a non-empty array');
  } else {
    const ids = new Set();
    for (const [index, event] of record.events.entries()) {
      if (!event || typeof event !== 'object' || Array.isArray(event)) {
        add(`events[${index}] must be an object`);
        continue;
      }
      if (typeof event.event_id !== 'string' || !/^[a-f0-9]{32}$/.test(event.event_id)) {
        add(`events[${index}].event_id must be a 32-character lowercase hexadecimal token`);
      } else if (ids.has(event.event_id)) {
        add(`events[${index}].event_id must be unique`);
      } else {
        ids.add(event.event_id);
      }
      if (typeof event.notes === 'string' && event.notes.length > 1000) {
        add(`events[${index}].notes exceeds 1000 characters`);
      }
      if (!Array.isArray(event.source_refs)) {
        add(`events[${index}].source_refs must be an array`);
      } else if (event.source_refs.some(ref => typeof ref !== 'string' || ref.length > 500)) {
        add(`events[${index}].source_refs contains an invalid or oversized reference`);
      }
    }
  }

  const amounts = record.amounts || {};
  const paid = amounts.paid_verified_minor_units || 0;
  if (!Number.isSafeInteger(paid) || paid < 0) {
    add('paid_verified_minor_units must be a non-negative safe integer');
  }

  if (record.status === 'paid_verified') {
    const verification = record.payment_verification;
    if (!verification || verification.verified !== true) {
      add('paid_verified requires payment_verification.verified=true');
    }
    if (!verification || typeof verification.verified_at !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T/.test(verification.verified_at) ||
        !Number.isFinite(Date.parse(verification.verified_at))) {
      add('paid_verified requires a valid verification timestamp');
    }
    if (!verification || typeof verification.verification_method !== 'string' ||
        verification.verification_method.trim().length === 0 ||
        verification.verification_method.length > 300) {
      add('paid_verified requires a non-empty verification method of at most 300 characters');
    }
    if (!verification || typeof verification.evidence_ref !== 'string' ||
        verification.evidence_ref.trim().length === 0 ||
        verification.evidence_ref.length > 500) {
      add('paid_verified requires a non-empty evidence reference of at most 500 characters');
    }
    if (!verification || typeof verification.evidence_sha256 !== 'string' ||
        !/^[a-f0-9]{64}$/.test(verification.evidence_sha256)) {
      add('paid_verified requires a lowercase SHA-256 evidence digest');
    }
    const authorized = amounts.remedy_authorized_minor_units;
    if (!Number.isSafeInteger(authorized) || authorized <= 0 ||
        !Number.isSafeInteger(paid) || paid <= 0 || paid > authorized) {
      add('paid_verified amount must be positive and not exceed the authorized remedy amount');
    }
    if (!Array.isArray(record.events) ||
        !record.events.some(event => event && event.type === 'payment_verified' &&
          Array.isArray(event.source_refs) && event.source_refs.length > 0)) {
      add('paid_verified requires a payment_verified event with at least one evidence reference');
    }
  }

  return errors;
}

module.exports = { validateFamilyRecoveryCase };
