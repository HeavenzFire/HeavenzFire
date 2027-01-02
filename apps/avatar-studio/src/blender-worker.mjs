import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { access, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export const BLENDER_OUTPUTS = Object.freeze([
  Object.freeze({ name: "avatar.blend", extension: "blend" }),
  Object.freeze({ name: "avatar.glb", extension: "glb" }),
  Object.freeze({ name: "avatar.fbx", extension: "fbx" })
]);
const MAX_OUTPUT_BYTES = 48 * 1024 * 1024;

export function validateBlockoutInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("blender_blockout_input_invalid");
  if (Object.keys(input).some(key => key !== "displayName")) throw new TypeError("blender_blockout_unknown_field");
  const displayName = typeof input.displayName === "string" && input.displayName.trim()
    ? input.displayName.trim()
    : "HeavenzFire Avatar";
  if (displayName.length > 80 || /[\x00-\x1f]/.test(displayName)) throw new TypeError("blender_avatar_name_invalid");
  return { displayName };
}

export function buildBlenderWorkerArguments(scriptPath, inputPath) {
  if (typeof scriptPath !== "string" || !path.isAbsolute(scriptPath)) throw new TypeError("blender_worker_script_path_invalid");
  if (typeof inputPath !== "string" || !path.isAbsolute(inputPath)) throw new TypeError("blender_worker_input_path_invalid");
  return ["--background", "--factory-startup", "--python-exit-code", "1", "--python", scriptPath, "--", "--input", inputPath];
}

function sanitizedEnvironment(env) {
  return Object.fromEntries(Object.entries(env).filter(([key]) =>
    !/(TOKEN|SECRET|API_KEY|PASSWORD|PRIVATE_KEY|SERVICE_ROLE|CLIENT_SECRET)/i.test(key)
  ));
}

export async function runBlenderBlockout(input, options = {}) {
  const env = options.env || process.env;
  const spawnImpl = options.spawnImpl || spawn;
  const executable = env.BLENDER_EXE;
  if (!executable || !path.isAbsolute(executable)) {
    throw Object.assign(new Error("blender_executable_not_configured"), { status: 409 });
  }
  try { await access(executable); }
  catch { throw Object.assign(new Error("blender_executable_not_found"), { status: 409 }); }

  if (typeof options.scriptPath !== "string" || !path.isAbsolute(options.scriptPath) ||
      typeof options.taskRoot !== "string" || !path.isAbsolute(options.taskRoot)) {
    throw Object.assign(new Error("blender_worker_paths_not_configured"), { status: 500 });
  }
  const scriptPath = path.resolve(options.scriptPath);
  const taskRoot = path.resolve(options.taskRoot);
  try { await access(scriptPath); }
  catch { throw Object.assign(new Error("blender_worker_script_not_found"), { status: 500 }); }

  const validated = validateBlockoutInput(input);
  const taskId = randomUUID();
  const taskDir = path.join(taskRoot, taskId);
  await mkdir(taskDir, { recursive: true });
  const inputPath = path.join(taskDir, "request.json");
  await writeFile(inputPath, JSON.stringify({
    schema: "heavenzfire.blender-blockout.v1",
    taskId,
    displayName: validated.displayName,
    outputDir: taskDir
  }, null, 2) + "\n", { flag: "wx" });

  const args = buildBlenderWorkerArguments(scriptPath, inputPath);
  let stdout = "", stderr = "";
  await new Promise((resolve, reject) => {
    let settled = false;
    const finish = error => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve();
    };
    let child;
    try {
      child = spawnImpl(executable, args, {
        cwd: taskDir,
        env: sanitizedEnvironment(env),
        shell: false,
        detached: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"]
      });
    } catch (error) {
      finish(Object.assign(new Error("blender_spawn_failed: " + error.message), { status: 500 }));
      return;
    }
    child.stdout?.on("data", chunk => { if (stdout.length < 32000) stdout += String(chunk).slice(0, 32000 - stdout.length); });
    child.stderr?.on("data", chunk => { if (stderr.length < 32000) stderr += String(chunk).slice(0, 32000 - stderr.length); });
    child.once("error", error => finish(Object.assign(new Error("blender_spawn_failed: " + error.message), { status: 500 })));
    child.once("close", code => {
      if (code !== 0) {
        const detail = stderr.trim().slice(-1800) || stdout.trim().slice(-1800) || "no Blender diagnostic was emitted";
        finish(Object.assign(new Error("blender_worker_failed (exit " + code + "): " + detail), { status: 500 }));
      } else finish();
    });
  });

  let receipt;
  try { receipt = JSON.parse(await readFile(path.join(taskDir, "receipt.json"), "utf8")); }
  catch { throw Object.assign(new Error("blender_worker_receipt_missing_or_invalid"), { status: 502 }); }
  if (receipt.schema !== "heavenzfire.blender-blockout-receipt.v1" ||
      receipt.taskId !== taskId ||
      !Array.isArray(receipt.files) ||
      receipt.files.length !== BLENDER_OUTPUTS.length) {
    throw Object.assign(new Error("blender_worker_receipt_schema_invalid"), { status: 502 });
  }

  const files = [];
  for (const expected of BLENDER_OUTPUTS) {
    if (!receipt.files.includes(expected.name)) {
      throw Object.assign(new Error("blender_worker_output_missing: " + expected.name), { status: 502 });
    }
    const filePath = path.join(taskDir, expected.name);
    const fileInfo = await stat(filePath);
    if (!fileInfo.isFile() || fileInfo.size < 1 || fileInfo.size > MAX_OUTPUT_BYTES) {
      throw Object.assign(new Error("blender_worker_output_size_invalid: " + expected.name), { status: 502 });
    }
    files.push({ ...expected, bytes: await readFile(filePath) });
  }
  return {
    taskId,
    displayName: validated.displayName,
    blenderVersion: String(receipt.blenderVersion || "unknown").slice(0, 80),
    jointCount: Number.isInteger(receipt.jointCount) ? receipt.jointCount : null,
    animations: Array.isArray(receipt.animations) ? receipt.animations.slice(0, 8) : [],
    files
  };
}
