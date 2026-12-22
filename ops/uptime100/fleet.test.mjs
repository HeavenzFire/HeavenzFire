import test from "node:test";
import assert from "node:assert/strict";
import {
  ARCHETYPES, CHARTER_ID, GOAL, TERMINOLOGY, QUORUM,
  REPLICAS_PER_ARCHETYPE, checkAlignment, majorityAvailability
} from "./fleet.mjs";

const validHeartbeat = () => ({
  type: "heartbeat",
  instanceId: "00000000-0000-4000-8000-000000000001",
  archetype: ARCHETYPES[0],
  sequence: 1,
  alignment: { charterId: CHARTER_ID, goal: GOAL, terminology: TERMINOLOGY },
  provenance: { sourceCommit: "a".repeat(40), digest: "b".repeat(64) }
});

test("fleet topology is 8 archetypes x 13 replicas = 104 workers", () => {
  assert.equal(ARCHETYPES.length, 8);
  assert.equal(REPLICAS_PER_ARCHETYPE, 13);
  assert.equal(ARCHETYPES.length * REPLICAS_PER_ARCHETYPE, 104);
  assert.equal(QUORUM, 7);
});

test("valid emulation heartbeat passes charter, terminology, and provenance", () => {
  assert.deepEqual(checkAlignment(validHeartbeat()), { aligned: true, reasons: [] });
});

test("simulation terminology is rejected", () => {
  const heartbeat = validHeartbeat();
  heartbeat.alignment.terminology = "simulation";
  assert.deepEqual(checkAlignment(heartbeat), {
    aligned: false, reasons: ["terminology_mismatch"]
  });
});

test("wrong charter and goal fail closed", () => {
  const heartbeat = validHeartbeat();
  heartbeat.alignment.charterId = "other.charter";
  heartbeat.alignment.goal = "unbounded autonomy";
  assert.deepEqual(checkAlignment(heartbeat), {
    aligned: false, reasons: ["charter_mismatch", "goal_mismatch"]
  });
});

test("missing or malformed provenance is quarantinable", () => {
  const heartbeat = validHeartbeat();
  heartbeat.provenance.sourceCommit = "main";
  heartbeat.provenance.digest = "not-a-digest";
  assert.deepEqual(checkAlignment(heartbeat), {
    aligned: false,
    reasons: ["source_commit_missing_or_unpinned", "provenance_digest_missing"]
  });
});

test("unknown archetype and missing instance identity fail closed", () => {
  const heartbeat = validHeartbeat();
  heartbeat.instanceId = "";
  heartbeat.archetype = "unregistered-role";
  assert.deepEqual(checkAlignment(heartbeat), {
    aligned: false, reasons: ["instance_id_missing", "unknown_archetype"]
  });
});

test("majority availability uses 7-of-13 binomial quorum", () => {
  const availability = majorityAvailability(0.99);
  assert.ok(availability > 0.999999);
  assert.ok(availability <= 1);
  assert.throws(() => majorityAvailability(1.1), RangeError);
  assert.throws(() => majorityAvailability(0.99, 13, 14), RangeError);
});
