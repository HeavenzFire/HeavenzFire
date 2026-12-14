import test from "node:test";
import assert from "node:assert/strict";
import { buildFfmpegArgs, PRESETS } from "../export.mjs";

test("all documented presets produce FFmpeg filter graphs", () => {
  for (const name of Object.keys(PRESETS)) {
    const args = buildFfmpegArgs("input file.mp4", "output file.mp4", name);
    assert.ok(args.includes("-vf"));
    assert.ok(args.some((arg) => arg.includes("eq=")));
    assert.ok(args.some((arg) => arg.includes("unsharp=")));
  }
});

test("paths containing spaces remain individual arguments", () => {
  const args = buildFfmpegArgs("C:/Videos/my source.mp4", "C:/Videos/my result.mp4");
  assert.equal(args[args.indexOf("-i") + 1], "C:/Videos/my source.mp4");
  assert.equal(args.at(-1), "C:/Videos/my result.mp4");
});

test("source and destination cannot be the same path", () => {
  assert.throws(() => buildFfmpegArgs("clip.mp4", "./clip.mp4"), /must not overwrite/);
});

test("unknown presets are rejected", () => {
  assert.throws(() => buildFfmpegArgs("in.mp4", "out.mp4", "invented"), /Unknown preset/);
});

test("missing paths are rejected", () => {
  assert.throws(() => buildFfmpegArgs("", "out.mp4"), /Input path/);
  assert.throws(() => buildFfmpegArgs("in.mp4", ""), /Output path/);
});

test("FFmpeg invocation is configured not to use a shell or overwrite output", () => {
  const args = buildFfmpegArgs("in.mp4", "out.mp4");
  assert.ok(args.includes("-nostdin"));
  assert.ok(args.includes("-n"));
  assert.ok(!args.includes("-y"));
});