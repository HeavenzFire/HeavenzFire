import test from "node:test";
import assert from "node:assert/strict";
import { isAssetId, isJpeg, parseGenerateInput, safeTokenEqual } from "../src/core.js";

test("validates and normalizes generation input", () => {
  assert.deepEqual(parseGenerateInput({ prompt: "  a red fox  " }), {
    prompt: "a red fox", steps: 20, seed: null,
  });
});

test("accepts bounded steps and reproducible seeds", () => {
  assert.deepEqual(parseGenerateInput({ prompt: "portrait", steps: 22, seed: 123 }), {
    prompt: "portrait", steps: 22, seed: 123,
  });
});

test("rejects empty and oversized prompts", () => {
  assert.throws(() => parseGenerateInput({ prompt: "  " }), /Prompt is required/);
  assert.throws(() => parseGenerateInput({ prompt: "x".repeat(2049) }), /2048/);
});

test("rejects unsupported step counts and non-integers", () => {
  for (const steps of [0, 31, 1.5, "20", -1]) {
    assert.throws(() => parseGenerateInput({ prompt: "test", steps }));
  }
});

test("rejects invalid seeds", () => {
  for (const seed of [-1, 1.2, "5", 2147483648]) {
    assert.throws(() => parseGenerateInput({ prompt: "test", seed }));
  }
});

test("compares bearer tokens without accepting short or unequal values", () => {
  const token = "a".repeat(48);
  assert.equal(safeTokenEqual(token, token), true);
  assert.equal(safeTokenEqual(token, "b".repeat(48)), false);
  assert.equal(safeTokenEqual(token, token.slice(1)), false);
  assert.equal(safeTokenEqual("short", "short"), false);
});

test("validates asset IDs and JPEG signatures", () => {
  assert.equal(isAssetId("123e4567-e89b-12d3-a456-426614174000"), true);
  assert.equal(isAssetId("../secret"), false);
  assert.equal(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0x00])), true);
  assert.equal(isJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), false);
});

test("accepts the full local sampler range", () => {
  assert.deepEqual(parseGenerateInput({ prompt: "test", steps: 30 }), { prompt: "test", steps: 30, seed: null });
});
