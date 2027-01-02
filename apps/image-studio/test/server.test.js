import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loopbackUrl, makeWorkflow } from "../server.mjs";

test("ComfyUI route accepts loopback HTTP only", () => {
  assert.equal(loopbackUrl("http://127.0.0.1:8188"), "http://127.0.0.1:8188");
  assert.equal(loopbackUrl("http://localhost:8188"), "http://localhost:8188");
  assert.throws(() => loopbackUrl("https://127.0.0.1:8188"), /loopback only/);
  assert.throws(() => loopbackUrl("http://example.com:8188"), /loopback only/);
});

test("builds a complete SD workflow and records the exact seed", () => {
  const prepared = makeWorkflow({ prompt: "portrait", steps: 20, seed: 123 }, { COMFY_CHECKPOINT: "RealisticVisionV5.1_fp16.safetensors" });
  assert.equal(prepared.seed, 123);
  assert.equal(prepared.workflow["1"].inputs.ckpt_name, "RealisticVisionV5.1_fp16.safetensors");
  assert.equal(prepared.workflow["2"].inputs.text, "portrait");
  assert.equal(prepared.workflow["4"].inputs.width, 512);
  assert.equal(prepared.workflow["4"].inputs.height, 512);
  assert.equal(prepared.workflow["5"].inputs.seed, 123);
  assert.equal(prepared.workflow["5"].inputs.steps, 20);
  assert.equal(prepared.workflow["7"].class_type, "SaveImage");
});

test("random seed is materialized before the workflow is submitted", () => {
  const prepared = makeWorkflow({ prompt: "portrait", steps: 20, seed: null }, { COMFY_CHECKPOINT: "model.safetensors" });
  assert.ok(Number.isInteger(prepared.seed));
  assert.equal(prepared.workflow["5"].inputs.seed, prepared.seed);
  assert.ok(prepared.seed >= 0 && prepared.seed < 2147483647);
});

test("rejects missing or path-like checkpoints and invalid dimensions", () => {
  assert.throws(() => makeWorkflow({ prompt: "x", steps: 20, seed: 1 }, {}), /COMFY_CHECKPOINT/);
  assert.throws(() => makeWorkflow({ prompt: "x", steps: 20, seed: 1 }, { COMFY_CHECKPOINT: "../model.safetensors" }), /COMFY_CHECKPOINT/);
  assert.throws(() => makeWorkflow({ prompt: "x", steps: 20, seed: 1 }, { COMFY_CHECKPOINT: "model.safetensors", COMFY_WIDTH: "513" }), /multiples of 64/);
});

test("ComfyUI completion is event-driven with no polling loop or imposed deadline", async () => {
  const source = await readFile(new URL("../server.mjs", import.meta.url), "utf8");
  const runComfy = source.slice(source.indexOf("async function runComfy"), source.indexOf("export function createImageStudioServer"));
  assert.match(runComfy, /new WebSocket\(/);
  assert.match(runComfy, /execution_success/);
  assert.match(runComfy, /execution_error/);
  assert.doesNotMatch(runComfy, /AbortSignal\.timeout|setTimeout|Date\.now\(\)\s*\+|while\s*\(/);
  assert.doesNotMatch(source, /AbortSignal\.timeout/);
});
