import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { validateBlockoutInput, buildBlenderWorkerArguments, runBlenderBlockout } from "../src/blender-worker.mjs";

test("Blender blockout name is bounded and rejects control characters", () => {
  assert.deepEqual(validateBlockoutInput({ displayName: "  My Avatar  " }), { displayName: "My Avatar" });
  assert.deepEqual(validateBlockoutInput({}), { displayName: "HeavenzFire Avatar" });
  assert.throws(() => validateBlockoutInput({ displayName: "bad\nname" }), /name_invalid/);
  assert.throws(() => validateBlockoutInput({ displayName: "x".repeat(81) }), /name_invalid/);
  assert.throws(() => validateBlockoutInput({ displayName: "Avatar", extra: true }), /unknown_field/);
});

test("Blender worker uses only the fixed background script and input file", () => {
  const scriptPath = path.resolve("scripts", "blender-avatar-worker.py");
  const inputPath = path.resolve("tasks", "123", "request.json");
  const args = buildBlenderWorkerArguments(scriptPath, inputPath);
  assert.deepEqual(args, ["--background", "--factory-startup", "--python-exit-code", "1", "--python", scriptPath, "--", "--input", inputPath]);
  assert.throws(() => buildBlenderWorkerArguments("relative.py", inputPath), /script_path_invalid/);
  assert.throws(() => buildBlenderWorkerArguments(scriptPath, "relative.json"), /input_path_invalid/);
});

test("missing Blender executable fails closed before spawn", async () => {
  await assert.rejects(runBlenderBlockout({ displayName: "Avatar" }, {
    env: {},
    scriptPath: path.resolve("scripts", "blender-avatar-worker.py"),
    taskRoot: path.resolve("tasks"),
    spawnImpl: () => { throw new Error("must_not_spawn"); }
  }), /executable_not_configured/);
});

test("worker accepts only predetermined files and does not inherit provider API keys", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "hf-blender-worker-"));
  const executable = path.join(root, "blender.exe");
  const scriptPath = path.join(root, "worker.py");
  const taskRoot = path.join(root, "tasks");
  await writeFile(executable, "test executable");
  await writeFile(scriptPath, "# test script\n");
  const observed = {};
  try {
    const result = await runBlenderBlockout({ displayName: "Avatar One" }, {
      env: {
        BLENDER_EXE: executable,
        PATH: process.env.PATH,
        MESHY_API_KEY: "must-not-forward",
        TRIPO_API_KEY: "must-not-forward"
      },
      scriptPath,
      taskRoot,
      spawnImpl: (_file, args, options) => {
        observed.args = args;
        observed.options = options;
        const child = new EventEmitter();
        child.stdout = new PassThrough();
        child.stderr = new PassThrough();
        setImmediate(async () => {
          const outputs = [
            ["avatar.blend", Buffer.from("blend-project")],
            ["avatar.glb", Buffer.from([0x67,0x6c,0x54,0x46,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0])],
            ["avatar.fbx", Buffer.from("fbx-project")]
          ];
          for (const [name, bytes] of outputs) await writeFile(path.join(options.cwd, name), bytes);
          const inputPath = args[args.indexOf("--input") + 1];
          const input = JSON.parse(await (await import("node:fs/promises")).readFile(inputPath, "utf8"));
          await writeFile(path.join(options.cwd, "receipt.json"), JSON.stringify({
            schema: "heavenzfire.blender-blockout-receipt.v1",
            taskId: input.taskId,
            blenderVersion: "4.x-test",
            jointCount: 16,
            animations: ["Idle", "Greet"],
            files: outputs.map(row => row[0])
          }));
          child.emit("close", 0);
        });
        return child;
      }
    });
    assert.deepEqual(result.files.map(file => file.extension), ["blend", "glb", "fbx"]);
    assert.equal(result.jointCount, 16);
    assert.equal(result.displayName, "Avatar One");
    assert.deepEqual(observed.args.slice(0, 6), ["--background", "--factory-startup", "--python-exit-code", "1", "--python", scriptPath]);
    assert.equal(observed.options.shell, false);
    assert.equal(observed.options.env.MESHY_API_KEY, undefined);
    assert.equal(observed.options.env.TRIPO_API_KEY, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
