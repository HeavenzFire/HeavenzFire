'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { deterministicUuid, createN8nJournalDispatcher } = require('./n8n-journal-dispatcher.cjs');

test('idempotency key maps to a stable RFC 4122 version 5 UUID-shaped task ID', () => {
  const first = deterministicUuid('n8n-execution-123');
  assert.equal(first, deterministicUuid('n8n-execution-123'));
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(first, deterministicUuid('n8n-execution-124'));
});

test('dispatcher maps normalized packet into the append-only task journal contract', async () => {
  let received;
  const dispatcher = createN8nJournalDispatcher({
    journal: { enqueue(task) { received = task; return { accepted: true, duplicate: false, task: { ...task, status: 'QUEUED' } }; } }
  });
  const result = await dispatcher.enqueue({
    schema: 'heavenzfire.packet.v1',
    task_id: 'task-example',
    packet_id: 'packet-example',
    intent: 'Run approved validation',
    risk_class: 'LOW',
    scope: ['UnifiedField/integrations'],
    dependencies: [],
    budget: { tokens: 500, time_ms: 5000, retries: 0 },
    logical_tick: 9,
    phase: 'INGEST',
    provenance: {
      idempotency_key: 'n8n-execution-123',
      event_id: 'event-123',
      source: 'n8n',
      received_at: '2026-12-13T00:00:00.000Z'
    }
  });
  assert.equal(result.accepted, true);
  assert.equal(received.objective, 'Run approved validation');
  assert.equal(received.risk_class, 'LOW');
  assert.equal(received.idempotency_key, 'n8n-execution-123');
  assert.deepEqual(received.scope, ['UnifiedField/integrations']);
  assert.equal(received.logical_tick, 9);
  assert.match(received.task_id, /^[0-9a-f-]{36}$/);
});

test('dispatcher rejects malformed packets and journal idempotency mismatches', async () => {
  const dispatcher = createN8nJournalDispatcher({
    journal: { enqueue(task) { return { accepted: false, duplicate: true, task: { ...task, idempotency_key: 'other-key' } }; } }
  });
  await assert.rejects(() => dispatcher.enqueue({ schema: 'wrong' }), /valid_ingest_packet_required/);
  await assert.rejects(() => dispatcher.enqueue({
    schema: 'heavenzfire.packet.v1', phase: 'INGEST', intent: 'x', provenance: { idempotency_key: 'key' }
  }), /task_journal_idempotency_mismatch/);
});
