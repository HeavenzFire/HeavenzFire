import { createHash } from "node:crypto";

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export function canonicalJson(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("non_finite_number");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isObject(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  throw new TypeError("unsupported_canonical_value");
}

export function sha256Hex(value) {
  const bytes = typeof value === "string" ? value : canonicalJson(value);
  return createHash("sha256").update(bytes, "utf8").digest("hex");
}

function isoTimestamp(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError("invalid_recorded_at");
  return date.toISOString();
}

function eventHash(event) {
  const { event_sha256: ignored, ...body } = event;
  return sha256Hex(body);
}

export function createPriorArtRecord(input) {
  if (!isObject(input)) throw new TypeError("record_input_required");
  if (typeof input.record_id !== "string" || !input.record_id.trim()) throw new TypeError("record_id_required");
  if (!isObject(input.content)) throw new TypeError("content_object_required");
  const core = {
    schema_version: 1,
    record_id: input.record_id.trim(),
    recorded_at: isoTimestamp(input.recorded_at),
    content_sha256: sha256Hex(input.content),
    content_type: input.content_type ?? "application/json",
    provenance: input.provenance ?? { source: "unspecified" },
    inventor_assertions: Array.isArray(input.inventor_assertions) ? input.inventor_assertions : [],
    ownership_assertions: Array.isArray(input.ownership_assertions) ? input.ownership_assertions : [],
    legal_status: "evidence_record_only_not_a_patent_or_adjudication"
  };
  const record = { ...core, record_sha256: sha256Hex(core), events: [] };
  const first = {
    sequence: 1,
    event_type: "record_created",
    occurred_at: core.recorded_at,
    previous_event_sha256: null,
    evidence: { record_sha256: record.record_sha256 }
  };
  record.events.push({ ...first, event_sha256: eventHash(first) });
  return record;
}

export function appendEvidenceEvent(record, eventInput) {
  if (!verifyPriorArtRecord(record)) throw new TypeError("record_integrity_failed");
  if (!isObject(eventInput) || typeof eventInput.event_type !== "string" || !eventInput.event_type.trim()) {
    throw new TypeError("event_type_required");
  }
  const previous = record.events.at(-1);
  const body = {
    sequence: record.events.length + 1,
    event_type: eventInput.event_type.trim(),
    occurred_at: isoTimestamp(eventInput.occurred_at),
    previous_event_sha256: previous.event_sha256,
    evidence: eventInput.evidence ?? {}
  };
  return { ...record, events: [...record.events, { ...body, event_sha256: eventHash(body) }] };
}

export function verifyPriorArtRecord(record) {
  if (!isObject(record) || !Array.isArray(record.events)) return false;
  const { record_sha256: recordedHash, events, ...core } = record;
  if (sha256Hex(core) !== recordedHash) return false;
  let previous = null;
  for (let i = 0; i < events.length; i += 1) {
    const event = events[i];
    const { event_sha256: hash, ...body } = event;
    if (body.sequence !== i + 1 || body.previous_event_sha256 !== previous || eventHash(body) !== hash) return false;
    previous = hash;
  }
  return events.length > 0 && events[0].event_type === "record_created";
}
