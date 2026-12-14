import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const schema = JSON.parse(await readFile(new URL("./schemas/heavenzfire.event.v1.schema.json", import.meta.url), "utf8"));
test("event schema declares a closed heavenzfire.event.v1 envelope", () => {
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.equal(schema.properties.schema_version.const, "heavenzfire.event.v1");
  assert.equal(schema.additionalProperties, false);
  for (const key of ["event_id", "event_type", "occurred_at", "actor_id", "source", "trace_id", "consent", "payload"])
    assert.ok(schema.required.includes(key), key);
});
test("event schema requires explicit camera, microphone and sensor consent", () => {
  const consent = schema.properties.consent;
  assert.equal(consent.additionalProperties, false);
  assert.deepEqual(consent.required, ["camera", "microphone", "sensor_processing"]);
});
test("event payload does not define raw media or transcript fields", () => {
  const props = schema.properties.payload.properties;
  for (const key of ["frame", "image", "video", "audio", "transcript", "raw_media", "biometric"])
    assert.equal(Object.hasOwn(props, key), false, key);
});
