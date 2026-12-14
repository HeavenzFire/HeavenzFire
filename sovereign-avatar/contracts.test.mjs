import test from "node:test";
import assert from "node:assert/strict";
import { validateGestureCommand, validateSensorSample, makeEvent } from "./contracts.mjs";

const command = (overrides = {}) => ({
  actor: "sophia", gesture: "wave", intensity: 0.6, duration_ms: 1200,
  target: "camera", expression: "warm", idempotency_key: "idem-001",
  trace_id: "trace-001", ...overrides
});

test("accepts a bounded registered gesture", () => {
  assert.deepEqual(validateGestureCommand(command()), { valid: true, errors: [] });
});
test("rejects arbitrary bone/code fields", () => {
  const result = validateGestureCommand(command({ bone: "Head", rotation: [0, 0, 0], script: "alert(1)" }));
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("UNKNOWN_FIELD:bone"));
  assert.ok(result.errors.includes("UNKNOWN_FIELD:script"));
});
test("rejects out-of-range intensity and duration", () => {
  const result = validateGestureCommand(command({ intensity: 1.01, duration_ms: 60 }));
  assert.ok(result.errors.includes("INTENSITY_OUT_OF_RANGE"));
  assert.ok(result.errors.includes("DURATION_OUT_OF_RANGE"));
});
test("emergency stop denies otherwise valid commands", () => {
  assert.ok(validateGestureCommand(command(), { stopped: true }).errors.includes("EMERGENCY_STOP_ACTIVE"));
});
test("actor grants are enforced independently of actor identity", () => {
  assert.ok(validateGestureCommand(command(), { grantedActors: ["lucifer"] }).errors.includes("ACTOR_NOT_GRANTED"));
});
test("unknown sensor values remain null rather than silently becoming zero", () => {
  assert.deepEqual(validateSensorSample({
    channel: "proprioception", actor_id: "sophia", timestamp: "2026-12-14T20:00:00.000Z",
    source_kind: "unknown", value: null
  }), { valid: true, errors: [] });
  assert.ok(validateSensorSample({
    channel: "proprioception", actor_id: "sophia", timestamp: "2026-12-14T20:00:00.000Z",
    source_kind: "unknown", value: 0
  }).errors.includes("UNKNOWN_VALUE_MUST_BE_NULL"));
});
test("rejects malformed sensor values and confidence", () => {
  const result = validateSensorSample({
    channel: "touch", actor_id: "sophia", timestamp: "not-a-date",
    source_kind: "measured", value: Infinity, confidence: 3
  });
  assert.equal(result.valid, false);
});
test("creates event with mandatory consent and no raw media", () => {
  const event = makeEvent({
    eventId: "evt-1", eventType: "avatar.gesture.started",
    occurredAt: "2026-12-14T20:00:00.000Z", actorId: "sophia",
    source: "renderer", traceId: "trace-1",
    consent: { camera: "not_requested", microphone: "not_requested", sensor_processing: "granted" },
    payload: { gesture: "wave", status: "started" }, sequence: 1
  });
  assert.equal(event.schema_version, "heavenzfire.event.v1");
  assert.equal(event.sequence, 1);
  assert.throws(() => makeEvent({
    eventId: "evt-2", eventType: "avatar.sensor.sample",
    occurredAt: "2026-12-14T20:00:00.000Z", actorId: "sophia",
    source: "renderer", traceId: "trace-2",
    consent: { camera: "not_requested", microphone: "not_requested", sensor_processing: "granted" },
    payload: { frame: "base64..." }
  }), /RAW_MEDIA_FORBIDDEN/);
});
