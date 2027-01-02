import http from "node:http";
import { randomUUID, randomInt, createHash } from "node:crypto";
import { mkdir, readFile, writeFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseGenerateInput, safeTokenEqual, isJpeg } from "./src/core.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MAX_BODY = 12_000;
const MAX_IMAGE = 8 * 1024 * 1024;
const MAX_ASSETS = 1000;
const MAX_STORAGE = 4 * 1024 * 1024 * 1024;
const DAY_LIMIT = 50;
const MIME = { png: "image/png", jpg: "image/jpeg" };

export function loopbackUrl(raw) {
  const url = new URL(raw || "http://127.0.0.1:8188");
  if (url.protocol !== "http:" || url.username || url.password || url.search || url.hash || !["127.0.0.1", "localhost", "::1"].includes(url.hostname)) {
    throw new Error("ComfyUI endpoint must be HTTP on loopback only");
  }
  return url.toString().replace(/\/$/, "");
}
function send(res, status, value, headers = {}) {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers });
  res.end(body);
}
function tokenFor(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}
function sha256(data) { return createHash("sha256").update(data).digest("hex"); }
function imageExt(data) {
  if (data.length > 10_000 && data.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "png";
  if (isJpeg(new Uint8Array(data))) return "jpg";
  return null;
}
async function readBody(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error("Request body too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
export function makeWorkflow(input, env) {
  const checkpoint = String(env.COMFY_CHECKPOINT || "").trim();
  if (!checkpoint || checkpoint.includes("/") || checkpoint.includes("\\") || checkpoint.includes("..")) {
    throw new Error("COMFY_CHECKPOINT must name an installed checkpoint file");
  }
  const width = Number(env.COMFY_WIDTH || 512), height = Number(env.COMFY_HEIGHT || 512);
  if (![width, height].every(n => Number.isInteger(n) && n >= 256 && n <= 768 && n % 64 === 0)) throw new Error("Image dimensions must be multiples of 64 between 256 and 768");
  const seed = input.seed ?? randomInt(0, 2147483647);
  const workflow = {
    "1": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: checkpoint } },
    "2": { class_type: "CLIPTextEncode", inputs: { text: input.prompt, clip: ["1", 1] } },
    "3": { class_type: "CLIPTextEncode", inputs: { text: "low quality, blurry, distorted, malformed anatomy, extra fingers, watermark, text", clip: ["1", 1] } },
    "4": { class_type: "EmptyLatentImage", inputs: { width, height, batch_size: 1 } },
    "5": { class_type: "KSampler", inputs: { seed, steps: input.steps, cfg: 7, sampler_name: "euler", scheduler: "normal", denoise: 1, model: ["1", 0], positive: ["2", 0], negative: ["3", 0], latent_image: ["4", 0] } },
    "6": { class_type: "VAEDecode", inputs: { samples: ["5", 0], vae: ["1", 2] } },
    "7": { class_type: "SaveImage", inputs: { filename_prefix: "heavenzfire_image_studio", images: ["6", 0] } }
  };
  return { workflow, seed };
}
async function comfyRequest(base, route, options = {}) {
  const response = await fetch(base + route, options);
  if (!response.ok) throw new Error("ComfyUI " + route + " returned HTTP " + response.status);
  return response;
}
async function runComfy(base, workflow) {
  if (typeof WebSocket !== "function") throw new Error("This Image Studio runtime requires Node.js 22 or newer with native WebSocket support");
  const clientId = randomUUID();
  const wsBase = base.replace(/^http:/, "ws:");
  const socket = new WebSocket(wsBase + "/ws?clientId=" + encodeURIComponent(clientId));
  let promptId = null;
  const pending = [];
  let settle;
  const completion = new Promise((resolve, reject) => { settle = { resolve, reject }; });
  const onMessage = event => {
    let message;
    try { message = JSON.parse(typeof event.data === "string" ? event.data : String(event.data)); }
    catch { return; }
    const data = message?.data || {};
    if (!promptId) { pending.push(message); return; }
    if (data.prompt_id !== promptId) return;
    if (message.type === "execution_success") settle.resolve(data);
    if (message.type === "execution_error" || message.type === "execution_interrupted") {
      settle.reject(new Error(data.exception_message || ("ComfyUI job " + message.type)));
    }
  };
  const onClose = () => settle.reject(new Error("ComfyUI event stream closed before job completion"));
  const onError = () => settle.reject(new Error("ComfyUI event stream failed"));
  try {
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    socket.addEventListener("message", onMessage);
    socket.addEventListener("close", onClose, { once: true });
    socket.addEventListener("error", onError);
    const submit = await comfyRequest(base, "/prompt", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: workflow, client_id: clientId })
    });
    const result = await submit.json();
    promptId = result.prompt_id;
    if (typeof promptId !== "string" || !promptId) throw new Error("ComfyUI did not return a prompt_id");
    const buffered = pending.find(message => message?.data?.prompt_id === promptId &&
      ["execution_success", "execution_error", "execution_interrupted"].includes(message.type));
    if (buffered) {
      if (buffered.type === "execution_success") settle.resolve(buffered.data);
      else settle.reject(new Error(buffered.data.exception_message || ("ComfyUI job " + buffered.type)));
    }
    await completion;
    const historyResponse = await comfyRequest(base, "/history/" + encodeURIComponent(promptId));
    const history = await historyResponse.json();
    const outputs = history[promptId]?.outputs || {};
    for (const node of Object.values(outputs)) {
      for (const item of node.images || []) {
        const query = new URLSearchParams({ filename: item.filename, subfolder: item.subfolder || "", type: item.type || "output" });
        const imageResponse = await comfyRequest(base, "/view?" + query.toString());
        const bytes = Buffer.from(await imageResponse.arrayBuffer());
        if (!imageExt(bytes) || bytes.length > MAX_IMAGE) throw new Error("ComfyUI returned an invalid or oversized image");
        return { bytes, promptId };
      }
    }
    throw new Error("ComfyUI reported completion without a saved image output");
  } finally {
    socket.removeEventListener("message", onMessage);
    socket.removeEventListener("error", onError);
    if (socket.readyState === WebSocket.OPEN) socket.close();
  }
}
export function createImageStudioServer({ env = process.env } = {}) {
  const token = String(env.STUDIO_API_TOKEN || "");
  if (token.length < 32) throw new Error("STUDIO_API_TOKEN must be configured with at least 32 characters");
  const comfy = loopbackUrl(env.COMFY_URL);
  const dataDir = path.resolve(env.HF_IMAGE_STUDIO_DIR || (process.platform === "win32" ? "D:\\HeavenzFire\\ImageStudio" : path.join(ROOT, "data")));
  const assetsDir = path.join(dataDir, "assets"), receiptsDir = path.join(dataDir, "receipts");
  let queue = Promise.resolve();
  const enqueue = task => { const next = queue.then(task, task); queue = next.catch(() => {}); return next; };
  async function listReceipts() {
    await mkdir(receiptsDir, { recursive: true });
    const names = (await readdir(receiptsDir)).filter(n => /^[0-9a-f-]{36}\.json$/.test(n));
    const items = [];
    for (const name of names) { try { items.push(JSON.parse(await readFile(path.join(receiptsDir, name), "utf8"))); } catch {} }
    return items.sort((a,b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 50);
  }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/") { res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); return res.end(await readFile(path.join(ROOT, "public", "index.html"))); }
    if (req.method === "GET" && url.pathname === "/api/health") {
      if (!String(env.COMFY_CHECKPOINT || "").trim()) return send(res, 503, { ok: false, engine: "LOCAL_COMFYUI", generationEnabled: false, error: "COMFY_CHECKPOINT is not configured" });
      try {
        await comfyRequest(comfy, "/system_stats");
        return send(res, 200, { ok: true, engine: "LOCAL_COMFYUI", generationEnabled: true, model: env.COMFY_CHECKPOINT || null, storage: dataDir });
      } catch (error) { return send(res, 503, { ok: false, engine: "LOCAL_COMFYUI", generationEnabled: false, error: error.message }); }
    }
    if (!safeTokenEqual(token, tokenFor(req))) return send(res, 401, { error: "Unauthorized" });
    if (req.method === "POST" && url.pathname === "/api/generate") {
      try {
        const input = parseGenerateInput(await readBody(req));
        const result = await enqueue(async () => {
          const receipts = await listReceipts();
          const today = new Date().toISOString().slice(0, 10);
          const todayCount = receipts.filter(r => r.createdAt.slice(0, 10) === today).length;
          if (todayCount >= DAY_LIMIT) throw Object.assign(new Error("Daily local generation limit reached"), { status: 429 });
          await mkdir(assetsDir, { recursive: true });
          const files = await readdir(assetsDir);
          if (files.length >= MAX_ASSETS) throw Object.assign(new Error("Image asset limit reached"), { status: 507 });
          let used = 0;
          for (const name of files) { try { used += (await stat(path.join(assetsDir, name))).size; } catch {} }
          if (used >= MAX_STORAGE) throw Object.assign(new Error("Local image storage budget reached"), { status: 507 });
          const prepared = makeWorkflow(input, env);
          const generated = await runComfy(comfy, prepared.workflow);
          const ext = imageExt(generated.bytes);
          if (!ext || generated.bytes.length + used > MAX_STORAGE) throw Object.assign(new Error("Image exceeds local storage budget"), { status: 507 });
          const id = randomUUID(), createdAt = new Date().toISOString(), digest = sha256(generated.bytes);
          await writeFile(path.join(assetsDir, id + "." + ext), generated.bytes, { flag: "wx" });
          const receipt = { schema: "heavenzfire.image.receipt.v1", id, createdAt, backend: "LOCAL_COMFYUI", model: env.COMFY_CHECKPOINT, prompt: input.prompt, seed: prepared.seed, steps: input.steps, promptId: generated.promptId, output: { filename: id + "." + ext, format: ext, bytes: generated.bytes.length, sha256: digest } };
          await writeFile(path.join(receiptsDir, id + ".json"), JSON.stringify(receipt, null, 2) + "\n", { flag: "wx" });
          return { id, imageUrl: "/api/assets/" + id, receipt };
        });
        return send(res, 200, result);
      } catch (error) { return send(res, error.status || 400, { error: error.message || "Generation failed" }); }
    }
    const asset = url.pathname.match(/^\/api\/assets\/([0-9a-f-]{36})$/i);
    if (req.method === "GET" && asset) {
      let receipt; try { receipt = JSON.parse(await readFile(path.join(receiptsDir, asset[1] + ".json"), "utf8")); } catch { return send(res, 404, { error: "Asset not found" }); }
      const format = receipt.output?.format;
      if (receipt.id !== asset[1] || !["png", "jpg"].includes(format)) return send(res, 404, { error: "Asset receipt is invalid" });
      try { const bytes = await readFile(path.join(assetsDir, asset[1] + "." + format)); res.writeHead(200, { "content-type": MIME[format], "cache-control": "private, no-store", "x-content-type-options": "nosniff" }); return res.end(bytes); }
      catch { return send(res, 404, { error: "Asset bytes missing" }); }
    }
    const receiptMatch = url.pathname.match(/^\/api\/receipts\/([0-9a-f-]{36})$/i);
    if (req.method === "GET" && receiptMatch) {
      try { const receipt = JSON.parse(await readFile(path.join(receiptsDir, receiptMatch[1] + ".json"), "utf8")); return send(res, 200, receipt); } catch { return send(res, 404, { error: "Receipt not found" }); }
    }
    if (req.method === "GET" && url.pathname === "/api/history") return send(res, 200, { receipts: await listReceipts() });
    return send(res, 404, { error: "Not found" });
  });
  return { server, listen(port = Number(env.PORT || 8787)) { return new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", () => resolve(server.address())); }); }, close() { return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); } };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const app = createImageStudioServer();
    const address = await app.listen();
    process.stdout.write("HeavenzFire Image Studio listening at http://127.0.0.1:" + address.port + "\n");
  } catch (error) { process.stderr.write(error.message + "\n"); process.exitCode = 1; }
}
