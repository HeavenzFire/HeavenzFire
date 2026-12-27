import test from "node:test";
import assert from "node:assert/strict";
import { appendEvidenceEvent, canonicalJson, createPriorArtRecord, sha256Hex, verifyPriorArtRecord } from "./record.mjs";

const fixture = () => createPriorArtRecord({
  record_id: "fixture-001",
  recorded_at: "2026-12-27T12:00:00-06:00",
  content: { title: "Synthetic invention disclosure", claims: ["alpha", "beta"] },
  provenance: { source: "synthetic-test-fixture", source_ref: "fixture://001" },
  inventor_assertions: [{ subject_ref: "inventor:test-1", asserted_role: "inventor" }],
  ownership_assertions: [{ claimant_ref: "claimant:test-1", basis: "unverified_assertion" }]
});

test("canonical JSON sorts object keys and preserves array order", () => {
  assert.equal(canonicalJson({ z: 1, a: [2, 1] }), '{"a":[2,1],"z":1}');
  assert.equal(sha256Hex({ z: 1, a: 2 }), sha256Hex({ a: 2, z: 1 }));
});

test("record binds normalized timestamp, content hash and provenance", () => {
  const record = fixture();
  assert.equal(record.recorded_at, "2026-12-27T18:00:00.000Z");
  assert.match(record.content_sha256, /^[a-f0-9]{64}$/);
  assert.match(record.record_sha256, /^[a-f0-9]{64}$/);
  assert.equal(record.legal_status, "evidence_record_only_not_a_patent_or_adjudication");
  assert.equal(verifyPriorArtRecord(record), true);
});

test("append-only evidence event links to prior event hash", () => {
  const first = fixture();
  const second = appendEvidenceEvent(first, { event_type: "ownership_assertion_challenged", occurred_at: "2026-12-27T18:01:00Z", evidence: { evidence_ref: "fixture://challenge-1" } });
  assert.equal(second.events.length, 2);
  assert.equal(second.events[1].previous_event_sha256, first.events[0].event_sha256);
  assert.equal(verifyPriorArtRecord(second), true);
  assert.equal(first.events.length, 1);
});

test("tampering with an event is detected", () => {
  const tampered = structuredClone(fixture());
  tampered.events[0].evidence.record_sha256 = "0".repeat(64);
  assert.equal(verifyPriorArtRecord(tampered), false);
});

test("invalid timestamp and unsupported canonical values are rejected", () => {
  assert.throws(() => createPriorArtRecord({ record_id: "x", recorded_at: "not-a-date", content: {} }));
  assert.throws(() => canonicalJson({ bad: undefined }));
});
