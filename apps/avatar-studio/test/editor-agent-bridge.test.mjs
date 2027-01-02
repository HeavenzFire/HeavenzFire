import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("browser editor exposes every server-approved scene agent action", async () => {
  const source = await readFile(new URL("../src/editor.js", import.meta.url), "utf8");
  for (const tool of [
    "create_scene_primitive",
    "transform_selected_object",
    "set_selected_material",
    "select_rig_bone",
    "set_skeleton_visibility",
    "export_scene_glb"
  ]) {
    assert.ok(source.includes('" + tool + "') || source.includes('"' + tool + '"'), "missing browser action: " + tool);
  }
  assert.match(source, /function applyAgentAction\(/);
  assert.match(source, /addPrimitive, loadGlb, exportGlb, applyAgentAction/);
});
