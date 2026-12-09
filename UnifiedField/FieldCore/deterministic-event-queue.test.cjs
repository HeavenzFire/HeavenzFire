'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDeterministicEventQueue } = require('./deterministic-event-queue.cjs');
const digestA = 'a'.repeat(64);
const digestB = 'b'.repeat(64);
function task(taskId, eventKey, priority, payloadDigest = digestA) { return { taskId, eventKey, priority, payloadDigest }; }
test('queue orders by descending priority then stable task ID', () => { const q = createDeterministicEventQueue({ maxPending: 3 }); q.enqueue(task('z', 'ez', 2)); q.enqueue(task('b', 'eb', 5)); q.enqueue(task('a', 'ea', 5)); assert.deepEqual([q.claim().taskId, q.claim().taskId, q.claim().taskId], ['a', 'b', 'z']); });
test('duplicate event with identical digest is suppressed until acknowledged', () => { const q = createDeterministicEventQueue(); assert.equal(q.enqueue(task('one', 'event-1', 1)), true); assert.equal(q.enqueue(task('two', 'event-1', 9)), false); assert.equal(q.claim().taskId, 'one'); assert.equal(q.enqueue(task('three', 'event-1', 1)), false); assert.equal(q.acknowledge('event-1'), true); assert.equal(q.enqueue(task('three', 'event-1', 1)), true); });
test('event key reused with a different payload is rejected', () => { const q = createDeterministicEventQueue(); q.enqueue(task('one', 'event-1', 1)); assert.throws(() => q.enqueue(task('two', 'event-1', 1, digestB)), /different_payload/); });
test('pending capacity is hard bounded', () => { const q = createDeterministicEventQueue({ maxPending: 1 }); q.enqueue(task('one', 'event-1', 1)); assert.throws(() => q.enqueue(task('two', 'event-2', 1)), /outstanding_queue_capacity/); });
test('claimed tasks retain bounded capacity until acknowledged', () => { const q = createDeterministicEventQueue({ maxPending: 1 }); q.enqueue(task('one', 'event-1', 1)); q.claim(); assert.throws(() => q.enqueue(task('two', 'event-2', 1)), /outstanding_queue_capacity/); q.acknowledge('event-1'); assert.equal(q.enqueue(task('two', 'event-2', 1)), true); });
test('invalid task envelope is rejected', () => { const q = createDeterministicEventQueue(); assert.throws(() => q.enqueue({ taskId: 'one', eventKey: 'event-1', priority: 1, payloadDigest: 'bad' }), /invalid_task_envelope/); });
test('empty queue claim returns null', () => { assert.equal(createDeterministicEventQueue().claim(), null); });
