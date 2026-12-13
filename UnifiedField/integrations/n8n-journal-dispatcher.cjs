'use strict';

const crypto = require('node:crypto');

function deterministicUuid(seed) {
  const namespace = Buffer.from('6ba7b8109dad11d180b400c04fd430c8', 'hex');
  const bytes = crypto.createHash('sha1').update(namespace).update(String(seed)).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // UUID version 5 layout; SHA-256 is the digest source.
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
}

function createN8nJournalDispatcher(options = {}) {
  const journal = options.journal;
  if (!journal || typeof journal.enqueue !== 'function') throw new TypeError('offline_task_journal_required');

  async function enqueue(packet) {
    if (!packet || packet.schema !== 'heavenzfire.packet.v1' || packet.phase !== 'INGEST') {
      throw new TypeError('valid_ingest_packet_required');
    }
    if (!packet.provenance || typeof packet.provenance.idempotency_key !== 'string') {
      throw new TypeError('packet_idempotency_key_required');
    }
    const task = {
      task_id: deterministicUuid(packet.provenance.idempotency_key),
      objective: packet.intent,
      risk_class: packet.risk_class || 'MEDIUM',
      idempotency_key: packet.provenance.idempotency_key,
      scope: Array.isArray(packet.scope) ? [...packet.scope] : [],
      dependencies: Array.isArray(packet.dependencies) ? [...packet.dependencies] : [],
      evidence_refs: [],
      budget: packet.budget,
      source: packet.provenance.source,
      source_event_id: packet.provenance.event_id,
      packet_id: packet.packet_id,
      logical_tick: packet.logical_tick,
      created_utc: packet.provenance.received_at
    };
    const result = journal.enqueue(task);
    if (!result || (!result.accepted && !result.duplicate)) throw new Error('task_journal_did_not_accept_event');
    if (result.task && result.task.idempotency_key !== task.idempotency_key) {
      throw new Error('task_journal_idempotency_mismatch');
    }
    return result;
  }

  return Object.freeze({ enqueue });
}

module.exports = { deterministicUuid, createN8nJournalDispatcher };
