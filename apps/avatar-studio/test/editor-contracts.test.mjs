import test from "node:test";
import assert from "node:assert/strict";
import { EDITOR_PRIMITIVES, parseTransformValue, primitiveSpec, objectDisplayName } from "../src/editor-contracts.mjs";

test("only supported scene primitives are accepted", () => {
  assert.deepEqual(Object.keys(EDITOR_PRIMITIVES).sort(), ["box", "cylinder", "sphere"]);
  assert.equal(primitiveSpec("box").defaultName, "Box");
  assert.throws(() => primitiveSpec("torus-knot"), /primitive_type_unsupported/);
});

test("transform input is finite and bounded by operation type", () => {
  assert.equal(parseTransformValue("12.5", "position"), 12.5);
  assert.equal(parseTransformValue(999999, "position"), 10000);
  assert.equal(parseTransformValue(-999999, "rotation"), -360000);
  assert.equal(parseTransformValue(0, "scale"), 0.001);
  assert.throws(() => parseTransformValue("not-a-number", "position"), /finite/);
  assert.throws(() => parseTransformValue(1, "unknown"), /transform_kind_invalid/);
});

test("object labels are bounded and have a safe fallback", () => {
  assert.equal(objectDisplayName({ name: "  Hero Mesh " }), "Hero Mesh");
  assert.equal(objectDisplayName({ name: "  " }), "Object");
  assert.equal(objectDisplayName({ name: "A".repeat(200) }).length, 100);
});
