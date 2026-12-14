/**
 * W3-0 command boundary. This module validates intent; it does not render,
 * solve IK, access devices, or claim a command completed.
 */
export const ACTORS = Object.freeze(["sophia", "lucifer"]);
export const GESTURES = Object.freeze([
  "wave", "greet", "nod", "shake_head", "open_palm", "point_soft",
  "explain", "think", "listen", "idle", "sit", "stand"
]);
export const TARGETS = Object.freeze(["camera", "user_screen", "stage_center"]);
export const EXPRESSIONS = Object.freeze([
  "neutral", "warm", "curious", "focused", "concerned", "amused"
]);
export const SENSOR_CHANNELS = Object.freeze([
  "proprioception", "touch", "temperature_analogue", "vestibular",
  "auditory", "visual", "actuator"
]);

const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const finite = value => typeof value === "number" && Number.isFinite(value);
const boundedString = (value, max = 128) =>
  typeof value === "string" && value.length > 0 && value.length <= max;

export function validateGestureCommand(input, { stopped = false, grantedActors = ACTORS } = {}) {
  const errors = [];
  if (stopped) errors.push("EMERGENCY_STOP_ACTIVE");
  if (!isRecord(input)) return { valid: false, errors: ["COMMAND_NOT_OBJECT"] };
  if (!ACTORS.includes(input.actor)) errors.push("UNKNOWN_ACTOR");
  else if (!grantedActors.includes(input.actor)) errors.push("ACTOR_NOT_GRANTED");
  if (!GESTURES.includes(input.gesture)) errors.push("UNKNOWN_GESTURE");
  if (!finite(input.intensity) || input.intensity < 0 || input.intensity > 1) errors.push("INTENSITY_OUT_OF_RANGE");
  if (!Number.isInteger(input.duration_ms) || input.duration_ms < 100 || input.duration_ms > 10_000) errors.push("DURATION_OUT_OF_RANGE");
  if (input.target !== undefined && !TARGETS.includes(input.target)) errors.push("UNKNOWN_TARGET");
  if (input.expression !== undefined && !EXPRESSIONS.includes(input.expression)) errors.push("UNKNOWN_EXPRESSION");
  if (!boundedString(input.idempotency_key, 128)) errors.push("INVALID_IDEMPOTENCY_KEY");
  if (!boundedString(input.trace_id, 128)) errors.push("INVALID_TRACE_ID");
  const allowed = new Set(["actor", "gesture", "intensity", "duration_ms", "target", "expression", "idempotency_key", "trace_id"]);
  for (const key of Object.keys(input)) if (!allowed.has(key)) errors.push("UNKNOWN_FIELD:" + key);
  return { valid: errors.length === 0, errors };
}

export function validateSensorSample(sample) {
  const errors = [];
  if (!isRecord(sample)) return { valid: false, errors: ["SAMPLE_NOT_OBJECT"] };
  if (!SENSOR_CHANNELS.includes(sample.channel)) errors.push("UNKNOWN_SENSOR_CHANNEL");
  if (!boundedString(sample.actor_id, 32)) errors.push("INVALID_ACTOR_ID");
  if (!boundedString(sample.timestamp, 64) || Number.isNaN(Date.parse(sample.timestamp))) errors.push("INVALID_TIMESTAMP");
  if (!["measured", "derived", "estimated", "simulated", "unknown"].includes(sample.source_kind)) errors.push("INVALID_SOURCE_KIND");
  if (sample.confidence !== undefined && (!finite(sample.confidence) || sample.confidence < 0 || sample.confidence > 1)) errors.push("INVALID_CONFIDENCE");
  if (sample.value !== undefined && sample.value !== null && typeof sample.value !== "boolean" && typeof sample.value !== "string" && !finite(sample.value) && !(isRecord(sample.value) && Object.keys(sample.value).length <= 16 && Object.values(sample.value).every(v => finite(v)))) errors.push("INVALID_SENSOR_VALUE");
  if (sample.source_kind === "unknown" && sample.value !== null && sample.value !== undefined) errors.push("UNKNOWN_VALUE_MUST_BE_NULL");
  if (sample.unit !== undefined && (typeof sample.unit !== "string" || sample.unit.length > 32)) errors.push("INVALID_UNIT");
  return { valid: errors.length === 0, errors };
}

export function makeEvent({ eventId, eventType, occurredAt, actorId, source, traceId, consent, payload, sequence }) {
  if (!boundedString(eventId) || !boundedString(eventType, 96) || !/^[a-z][a-z0-9_.-]{1,95}$/.test(eventType) ||
      !boundedString(occurredAt, 64) || Number.isNaN(Date.parse(occurredAt)) ||
      !["sophia", "lucifer", "room", "system"].includes(actorId) ||
      !boundedString(source, 96) || !boundedString(traceId) ||
      !isRecord(consent) || !isRecord(payload) ||
      (sequence !== undefined && (!Number.isInteger(sequence) || sequence < 0))) {
    throw new TypeError("INVALID_HEAVENZFIRE_EVENT_V1");
  }
  const states = ["granted", "denied", "not_requested", "revoked", "not_applicable"];
  for (const key of ["camera", "microphone", "sensor_processing"]) {
    if (!states.includes(consent[key])) throw new TypeError("INVALID_CONSENT:" + key);
  }
  if (Object.keys(consent).some(key => !["camera", "microphone", "sensor_processing"].includes(key))) throw new TypeError("UNKNOWN_CONSENT_FIELD");
  const allowedPayload = new Set(["gesture", "clip", "status", "reason_code", "errors", "sensor_channel", "values", "confidence", "unit", "source_kind", "frame_time_ms", "active_clip", "intensity", "duration_ms", "bone_count", "morph_target_count", "animation_count", "sample_count"]);
  const forbidden = new Set(["frame", "image", "video", "audio", "transcript", "raw_media", "biometric"]);
  for (const key of Object.keys(payload)) {
    if (forbidden.has(key.toLowerCase())) throw new TypeError("RAW_MEDIA_FORBIDDEN:" + key);
    if (!allowedPayload.has(key)) throw new TypeError("UNKNOWN_EVENT_PAYLOAD_FIELD:" + key);
  }
  if (payload.values !== undefined) {
    if (!isRecord(payload.values) || Object.keys(payload.values).length > 32) throw new TypeError("INVALID_EVENT_VALUES");
    for (const [key, value] of Object.entries(payload.values)) {
      if (!boundedString(key, 64) || !(value === null || typeof value === "boolean" || boundedString(value, 128) || finite(value))) throw new TypeError("INVALID_EVENT_VALUE:" + key);
    }
  }
  if (payload.errors !== undefined && (!Array.isArray(payload.errors) || payload.errors.length > 32 || !payload.errors.every(v => boundedString(v, 128)))) throw new TypeError("INVALID_EVENT_ERRORS");
  if (payload.status !== undefined && !["accepted", "rejected", "started", "completed", "interrupted", "failed", "observed", "stopped"].includes(payload.status)) throw new TypeError("INVALID_EVENT_STATUS");
  for (const key of ["intensity", "confidence"]) if (payload[key] !== undefined && (!finite(payload[key]) || payload[key] < 0 || payload[key] > 1)) throw new TypeError("INVALID_EVENT_RANGE:" + key);
  for (const key of ["duration_ms", "bone_count", "morph_target_count", "animation_count", "sample_count"]) if (payload[key] !== undefined && (!Number.isInteger(payload[key]) || payload[key] < 0)) throw new TypeError("INVALID_EVENT_INTEGER:" + key);
  const event = {
    schema_version: "heavenzfire.event.v1", event_id: eventId, event_type: eventType,
    occurred_at: occurredAt, actor_id: actorId, source, trace_id: traceId,
    ...(sequence === undefined ? {} : { sequence }), consent, payload
  };
  return Object.freeze(event);
}
