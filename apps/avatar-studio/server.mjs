import http from "node:http";
import { spawn } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile, access } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AGENT_TOOLS, planCreativeTask, executeCreativePlan } from "./src/agent.mjs";
import { publicIntegrationState, publicProviderState, validateAssetName, validateAssetBytes } from "./src/contracts.mjs";
import { createTextTo3DTask, readTextTo3DTask } from "./src/providers.mjs";
import { runBlenderBlockout } from "./src/blender-worker.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DATA_DIR = process.platform === "win32" ? "D:\\HeavenzFire\\AvatarStudio" : path.join(ROOT, "data");
const DATA_DIR = path.resolve(process.env.HF_AVATAR_STUDIO_DIR || DEFAULT_DATA_DIR);
const MAX_ASSET_BYTES = 48 * 1024 * 1024;
const MAX_BODY_BYTES = 66 * 1024 * 1024;
const MIME = {
  glb: "model/gltf-binary", gltf: "model/gltf+json", fbx: "application/octet-stream",
  usd: "model/vnd.usd", usda: "text/plain", usdc: "application/octet-stream", usdz: "model/vnd.usdz+zip",
  obj: "text/plain", blend: "application/octet-stream", uproject: "application/json",
  "unity-project": "application/json", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
  webp: "image/webp", tga: "image/x-tga", tif: "image/tiff", tiff: "image/tiff",
  psd: "image/vnd.adobe.photoshop", kra: "application/x-krita", exr: "image/aces"
};

function sha256(bytes) { return createHash("sha256").update(bytes).digest("hex"); }
function send(res, status, value, headers = {}) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers
  });
  res.end(JSON.stringify(value));
}
function isLoopbackHostHeader(value, port) {
  if (typeof value !== "string" || !value) return false;
  try {
    const parsed = new URL("http://" + value);
    return ["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname) &&
      parsed.port === String(port) && !parsed.username && !parsed.password &&
      parsed.pathname === "/" && !parsed.search && !parsed.hash;
  } catch { return false; }
}
function originAllowed(origin, host) {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "http:" && parsed.host.toLowerCase() === String(host).toLowerCase() &&
      ["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname);
  } catch { return false; }
}
async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error("request_body_too_large"), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); }
  catch { throw Object.assign(new Error("invalid_json"), { status: 400 }); }
}
async function readCatalog(metaDir) {
  await mkdir(metaDir, { recursive: true });
  const names = (await readdir(metaDir)).filter(name => /^[0-9a-f-]{36}\.json$/.test(name));
  const assets = [];
  for (const name of names) {
    try { assets.push(JSON.parse(await readFile(path.join(metaDir, name), "utf8"))); } catch {}
  }
  return assets.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
} 
async function storeAssetBytes(dataDir, metaDir, name, extension, bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > MAX_ASSET_BYTES) {
    throw Object.assign(new Error("generated_asset_size_invalid: " + name), { status: 507 });
  }
  const validatedName = validateAssetName(name);
  if (validatedName.extension !== extension) throw Object.assign(new Error("generated_asset_extension_mismatch"), { status: 500 });
  if (extension === "glb" || extension === "png" || extension === "jpg" || extension === "jpeg") validateAssetBytes(extension, bytes);
  await mkdir(metaDir, { recursive: true });
  const id = randomUUID();
  const storageName = id + "." + extension;
  const asset = {
    schema: "heavenzfire.avatar-asset.v1",
    id, name: validatedName.name, extension, bytes: bytes.length,
    sha256: sha256(bytes), createdAt: new Date().toISOString(),
    storageName, previewable: extension === "glb",
    fileUrl: "/api/assets/" + id + "/file"
  };
  await writeFile(path.join(dataDir, storageName), bytes, { flag: "wx" });
  try {
    await writeFile(path.join(metaDir, id + ".json"), JSON.stringify(asset, null, 2) + "\n", { flag: "wx" });
  } catch (error) {
    const { rm } = await import("node:fs/promises");
    await rm(path.join(dataDir, storageName), { force: true });
    throw error;
  }
  return asset;
}

async function createBlenderAvatarBlockout(input, options) {
  const generated = await runBlenderBlockout(input, {
    env: options.env,
    scriptPath: path.join(ROOT, "scripts", "blender-avatar-worker.py"),
    taskRoot: path.join(options.dataDir, "blender-tasks"),
    spawnImpl: options.spawnImpl
  });
  const safeName = generated.displayName.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48) || "HeavenzFire_Avatar";
  const assets = [];
  for (const file of generated.files) {
    assets.push(await storeAssetBytes(options.dataDir, options.metaDir, safeName + "." + file.extension, file.extension, file.bytes));
  }
  return {
    taskId: generated.taskId,
    displayName: generated.displayName,
    blenderVersion: generated.blenderVersion,
    jointCount: generated.jointCount,
    animations: generated.animations,
    assets
  };
}

function executableMap(env) {
  return {
    blender: { executable: env.BLENDER_EXE, project: env.BLENDER_PROJECT, projectArgs: value => [value] },
    unreal: { executable: env.UNREAL_EDITOR_EXE, project: env.UNREAL_PROJECT, projectArgs: value => value ? [value] : [] },
    unity: { executable: env.UNITY_EDITOR_EXE, project: env.UNITY_PROJECT, projectArgs: value => value ? ["-projectPath", value] : [] },
    krita: { executable: env.KRITA_EXE, project: env.KRITA_PROJECT, projectArgs: value => value ? [value] : [] }
  };
}
async function launchIntegration(id, env) {
  const entry = executableMap(env)[id];
  if (!entry) throw Object.assign(new Error("integration_not_supported"), { status: 400 });
  if (!entry.executable || !path.isAbsolute(entry.executable)) {
    throw Object.assign(new Error(id + "_executable_not_configured"), { status: 409 });
  }
  try { await access(entry.executable); }
  catch { throw Object.assign(new Error(id + "_executable_not_found"), { status: 409 }); }
  if (entry.project) {
    if (!path.isAbsolute(entry.project) || !existsSync(entry.project)) {
      throw Object.assign(new Error(id + "_project_not_found"), { status: 409 });
    }
  }
  const args = entry.project ? entry.projectArgs(entry.project) : [];
  await new Promise((resolve, reject) => {
    const child = spawn(entry.executable, args, { detached: true, stdio: "ignore", shell: false, windowsHide: false });
    child.once("spawn", () => { child.unref(); resolve(); });
    child.once("error", error => reject(Object.assign(new Error("launch_failed: " + error.message), { status: 500 })));
  });
  return { ok: true, integration: id, launched: true };
}

export function createAvatarStudioServer(options = {}) {
  const env = options.env || process.env;
  const dataDir = path.resolve(env.HF_AVATAR_STUDIO_DIR || DATA_DIR);
  const metaDir = path.join(dataDir, "metadata");
  const fetchImpl = options.fetchImpl || fetch;
  const spawnImpl = options.spawnImpl;
  const server = http.createServer(async (req, res) => {
    const port = server.address()?.port || Number(env.PORT || 8790);
    if (!isLoopbackHostHeader(req.headers.host, port)) return send(res, 403, { error: "loopback_host_required" });
    if (!originAllowed(req.headers.origin, req.headers.host)) return send(res, 403, { error: "same_origin_required" });
    const url = new URL(req.url, "http://127.0.0.1:" + port);

    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net 'sha256-KY2EvpduDgytX0286rUS3C3ILjDRskkNkpALBs7WJK4='; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self' https:; media-src 'self' blob:; worker-src blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
      });
      return res.end(await readFile(path.join(ROOT, "public", "index.html")));
    }

    if (req.method === "GET" && url.pathname === "/api/health") {
      return send(res, 200, {
        ok: true, service: "heavenzfire-avatar-studio", mode: "loopback",
        assetStore: dataDir, maxAssetBytes: MAX_ASSET_BYTES,
        integrations: publicIntegrationState(env, existsSync),
        providers: publicProviderState(env),
        agenticDirector: {
          gateway: env.HEAVENZFIRE_AI_URL || "http://127.0.0.1:11800/v1",
          model: env.HEAVENZFIRE_AI_MODEL || "heavenzfire-qwen-0.5b",
          status: "not_probed",
          capabilities: AGENT_TOOLS
        },
        blenderAuthoring: { configured: Boolean(env.BLENDER_EXE && path.isAbsolute(env.BLENDER_EXE) && existsSync(env.BLENDER_EXE)), operation: "rigged-humanoid-blockout", outputs: ["blend", "glb", "fbx"] },
        existingAvatarBody: { endpoint: "http://127.0.0.1:8799", integration: "API contract available; live connection not probed" },
        video: { status: "planned_after_avatar_pipeline", enabled: false }
      });
    }

    if (req.method === "GET" && url.pathname === "/api/assets") {
      return send(res, 200, { assets: await readCatalog(metaDir) });
    }

    const assetRoute = url.pathname.match(/^\/api\/assets\/([0-9a-f-]{36})(?:\/(file))?$/i);
    if (req.method === "GET" && assetRoute) {
      const id = assetRoute[1];
      let asset;
      try { asset = JSON.parse(await readFile(path.join(metaDir, id + ".json"), "utf8")); }
      catch { return send(res, 404, { error: "asset_not_found" }); }
      if (asset.id !== id) return send(res, 404, { error: "asset_metadata_invalid" });
      if (!assetRoute[2]) return send(res, 200, asset);
      try {
        const bytes = await readFile(path.join(dataDir, asset.storageName));
        res.writeHead(200, {
          "content-type": MIME[asset.extension] || "application/octet-stream",
          "content-length": bytes.length,
          "cache-control": "private, no-store",
          "x-content-type-options": "nosniff",
          "content-disposition": "inline; filename*=UTF-8''" + encodeURIComponent(asset.name)
        });
        return res.end(bytes);
      } catch { return send(res, 404, { error: "asset_bytes_missing" }); }
    }

    if (req.method === "POST" && url.pathname === "/api/assets") {
      try {
        const body = await readJson(req);
        const { name, extension } = validateAssetName(body.name);
        if (typeof body.contentBase64 !== "string" || body.contentBase64.length > Math.ceil(MAX_ASSET_BYTES * 4 / 3) + 8) {
          return send(res, 413, { error: "asset_size_invalid" });
        }
        const bytes = Buffer.from(body.contentBase64, "base64");
        if (!bytes.length || bytes.length > MAX_ASSET_BYTES ||
            bytes.toString("base64").replace(/=+$/, "") !== body.contentBase64.replace(/=+$/, "")) {
          return send(res, 413, { error: "asset_size_or_encoding_invalid" });
        }
        validateAssetBytes(extension, bytes);
        await mkdir(metaDir, { recursive: true });
        const id = randomUUID();
        const storageName = id + "." + extension;
        const asset = {
          schema: "heavenzfire.avatar-asset.v1", id, name, extension,
          bytes: bytes.length, sha256: sha256(bytes), createdAt: new Date().toISOString(),
          storageName, previewable: extension === "glb",
          fileUrl: "/api/assets/" + id + "/file"
        };
        await writeFile(path.join(dataDir, storageName), bytes, { flag: "wx" });
        try {
          await writeFile(path.join(metaDir, id + ".json"), JSON.stringify(asset, null, 2) + "\n", { flag: "wx" });
        } catch (error) {
          const { rm } = await import("node:fs/promises");
          await rm(path.join(dataDir, storageName), { force: true });
          throw error;
        }
        return send(res, 201, { asset });
      } catch (error) { return send(res, error.status || 400, { error: error.message || "asset_import_failed" }); }
    }

    if (req.method === "POST" && url.pathname === "/api/blender/blockout") {
      try {
        const body = await readJson(req);
        const result = await createBlenderAvatarBlockout(body, { env, dataDir, metaDir, spawnImpl });
        return send(res, 201, result);
      } catch (error) { return send(res, error.status || 500, { error: error.message || "blender_blockout_failed" }); }
    }

    if (req.method === "POST" && url.pathname === "/api/launch") {
      try {
        const body = await readJson(req);
        if (typeof body.integration !== "string") return send(res, 400, { error: "integration_required" });
        return send(res, 200, await launchIntegration(body.integration, env));
      } catch (error) { return send(res, error.status || 500, { error: error.message || "launch_failed" }); }
    }

    if (req.method === "POST" && url.pathname === "/api/3d/jobs") {
      try {
        const body = await readJson(req);
        const job = await createTextTo3DTask(body.provider, body.prompt, { env, fetchImpl });
        return send(res, 202, job);
      } catch (error) { return send(res, error.status || 502, { error: error.message || "3d_job_submit_failed" }); }
    }

    const jobMatch = url.pathname.match(/^\/api\/3d\/jobs\/(meshy|tripo)\/([a-zA-Z0-9_-]{1,100})$/);
    if (req.method === "GET" && jobMatch) {
      try {
        const job = await readTextTo3DTask(jobMatch[1], jobMatch[2], { env, fetchImpl });
        return send(res, 200, job);
      } catch (error) { return send(res, error.status || 502, { error: error.message || "3d_job_status_failed" }); }
    }

    if (req.method === "POST" && url.pathname === "/api/agent/plan") {
      try {
        const body = await readJson(req);
        const plan = await planCreativeTask(body.brief, { env, fetchImpl, assets: await readCatalog(metaDir), scene: body.scene, blenderAvailable: Boolean(env.BLENDER_EXE && path.isAbsolute(env.BLENDER_EXE) && existsSync(env.BLENDER_EXE)) });
        return send(res, 200, { plan });
      } catch (error) { return send(res, error.status || 502, { error: error.message || "agent_plan_failed" }); }
    }

    if (req.method === "POST" && url.pathname === "/api/agent/execute") {
      try {
        const body = await readJson(req);
        const result = await executeCreativePlan({
          approved: body.approved === true,
          allowCloudCredits: body.allowCloudCredits === true,
          steps: body.steps
        }, {
          fetch: fetchImpl,
          listAssets: () => readCatalog(metaDir),
          launchIntegration: id => launchIntegration(id, env),
          createTextTo3DTask: (provider, prompt) => createTextTo3DTask(provider, prompt, { env, fetchImpl }),
          createBlenderBlockout: input => createBlenderAvatarBlockout(input, { env, dataDir, metaDir, spawnImpl })
        });
        return send(res, 200, result);
      } catch (error) { return send(res, error.status || 400, { error: error.message || "agent_execute_failed" }); }
    }

    return send(res, 404, { error: "not_found" });
  });

  return {
    server,
    listen(port = Number(env.PORT || 8790)) {
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", () => resolve(server.address()));
      });
    },
    close() { return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const app = createAvatarStudioServer();
    const address = await app.listen();
    process.stdout.write("HeavenzFire Avatar Studio listening at http://127.0.0.1:" + address.port + "\n");
  } catch (error) {
    process.stderr.write((error.message || "startup_failed") + "\n");
    process.exitCode = 1;
  }
}
