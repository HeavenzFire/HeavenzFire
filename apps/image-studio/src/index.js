import {
  DAILY_GENERATION_LIMIT, MODEL_ID, isAssetId, isJpeg,
  parseGenerateInput, safeTokenEqual,
} from "./core.js";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};
const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
const bearerToken = (request) => {
  const value = request.headers.get("authorization") || "";
  return value.startsWith("Bearer ") ? value.slice(7) : "";
};
const authorized = (request, env) => safeTokenEqual(env.STUDIO_API_TOKEN, bearerToken(request));
const unauthorized = () => jsonResponse({ error: "Unauthorized" }, 401);

function decodeBase64(value) {
  if (typeof value !== "string" || value.length > 24 * 1024 * 1024) {
    throw new Error("Image response is missing or exceeds the size limit");
  }
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function reserveDailySlot(env) {
  const day = new Date().toISOString().slice(0, 10);
  const id = env.QUOTA.idFromName("image-studio:" + day);
  const response = await env.QUOTA.get(id).fetch("https://quota.internal/reserve", { method: "POST" });
  if (!response.ok) throw new Error("Daily quota service unavailable");
  return response.json();
}

async function generate(request, env) {
  if (!authorized(request, env)) return unauthorized();
  if (env.ENABLE_GENERATION !== "true") {
    return jsonResponse({ error: "Generation is disabled until the Cloudflare account's free-plan billing state is verified." }, 503);
  }
  if (!env.STUDIO_API_TOKEN || !env.ASSETS_R2 || !env.AI || !env.QUOTA) {
    return jsonResponse({ error: "Image Studio runtime bindings are incomplete" }, 503);
  }
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > 12000) return jsonResponse({ error: "Request body is too large" }, 413);

  let input;
  try { input = parseGenerateInput(await request.json()); }
  catch (error) { return jsonResponse({ error: error.message || "Invalid request" }, 400); }

  let quota;
  try { quota = await reserveDailySlot(env); }
  catch { return jsonResponse({ error: "Daily quota guard is unavailable; generation failed closed." }, 503); }
  if (!quota.allowed) {
    return jsonResponse({
      error: "Daily Image Studio limit reached",
      limit: DAILY_GENERATION_LIMIT,
      used: quota.used,
      resetsAtUtc: quota.resetsAtUtc,
    }, 429);
  }

  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  try {
    const modelInput = { prompt: input.prompt, steps: input.steps };
    if (input.seed !== null) modelInput.seed = input.seed;
    const result = await env.AI.run(MODEL_ID, modelInput);
    const imageBytes = decodeBase64(result && result.image);
    if (!isJpeg(imageBytes)) throw new Error("Inference returned an unexpected image format");
    if (imageBytes.byteLength > 15 * 1024 * 1024) throw new Error("Generated image exceeds the 15 MB storage limit");

    const imageSha256 = await sha256Hex(imageBytes);
    const assetKey = "assets/" + id + ".jpg";
    const receiptKey = "receipts/" + Date.now().toString().padStart(13, "0") + "-" + id + ".json";
    await env.ASSETS_R2.put(assetKey, imageBytes, {
      httpMetadata: { contentType: "image/jpeg", cacheControl: "private, no-store" },
      customMetadata: { id, sha256: imageSha256, model: MODEL_ID },
    });

    const receipt = {
      schemaVersion: "1.0.0", id, status: "SUCCEEDED", createdAt,
      completedAt: new Date().toISOString(),
      provider: "cloudflare-workers-ai", model: MODEL_ID,
      prompt: input.prompt, steps: input.steps, seed: input.seed,
      output: { key: assetKey, contentType: "image/jpeg", bytes: imageBytes.byteLength, sha256: imageSha256 },
      quota: { usedToday: quota.used, dailyStudioLimit: DAILY_GENERATION_LIMIT },
    };
    await env.ASSETS_R2.put(receiptKey, JSON.stringify(receipt, null, 2), {
      httpMetadata: { contentType: "application/json", cacheControl: "private, no-store" },
      customMetadata: { id, status: "SUCCEEDED", sha256: imageSha256 },
    });
    return jsonResponse({
      id, status: "SUCCEEDED", imageUrl: "/api/assets/" + id,
      receiptUrl: "/api/receipts/" + id, receipt,
    }, 201);
  } catch {
    // Never refund a reserved slot: conservative accounting prevents retries
    // from exceeding the daily inference budget.
    return jsonResponse({ error: "Image generation or durable storage failed. The reserved daily slot remains consumed." }, 502);
  }
}

async function getAsset(id, env) {
  if (!isAssetId(id)) return jsonResponse({ error: "Invalid asset ID" }, 400);
  const object = await env.ASSETS_R2.get("assets/" + id + ".jpg");
  if (!object) return jsonResponse({ error: "Asset not found" }, 404);
  return new Response(object.body, { headers: {
    "content-type": "image/jpeg", "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox", etag: object.httpEtag,
  }});
}

async function getReceipt(id, env) {
  if (!isAssetId(id)) return jsonResponse({ error: "Invalid asset ID" }, 400);
  const listed = await env.ASSETS_R2.list({ prefix: "receipts/", limit: 1000 });
  const item = listed.objects.find((entry) => entry.key.endsWith("-" + id + ".json"));
  if (!item) return jsonResponse({ error: "Receipt not found" }, 404);
  const object = await env.ASSETS_R2.get(item.key);
  return object ? new Response(object.body, { headers: JSON_HEADERS }) :
    jsonResponse({ error: "Receipt not found" }, 404);
}

async function getHistory(env) {
  const listed = await env.ASSETS_R2.list({ prefix: "receipts/", limit: 100 });
  const keys = listed.objects.map((item) => item.key).sort().reverse().slice(0, 24);
  const receipts = [];
  for (const key of keys) {
    const object = await env.ASSETS_R2.get(key);
    if (!object) continue;
    try { receipts.push(JSON.parse(await object.text())); } catch { /* Skip malformed receipts. */ }
  }
  return jsonResponse({ receipts });
}

export class DailyQuota {
  constructor(ctx) { this.ctx = ctx; }
  async fetch(request) {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/reserve") {
      return new Response("Not found", { status: 404 });
    }
    const result = await this.ctx.storage.transaction(async (transaction) => {
      const used = (await transaction.get("used")) || 0;
      if (used >= DAILY_GENERATION_LIMIT) {
        return { allowed: false, used, resetsAtUtc: "00:00 UTC tomorrow" };
      }
      const next = used + 1;
      await transaction.put("used", next);
      return { allowed: true, used: next, remaining: DAILY_GENERATION_LIMIT - next };
    });
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/api/health") {
      return jsonResponse({
        service: "heavenzfire-image-studio", status: "online",
        provider: "Cloudflare Workers AI", model: MODEL_ID,
        generationEnabled: env.ENABLE_GENERATION === "true",
        storageConfigured: Boolean(env.ASSETS_R2), quotaGuardConfigured: Boolean(env.QUOTA),
      });
    }
    if (request.method === "POST" && url.pathname === "/api/generate") {
      if (request.headers.get("origin") && request.headers.get("origin") !== url.origin) {
        return jsonResponse({ error: "Cross-origin requests are not allowed" }, 403);
      }
      return generate(request, env);
    }
    if (request.method === "GET" && url.pathname === "/api/history") {
      if (!authorized(request, env)) return unauthorized();
      return env.ASSETS_R2 ? getHistory(env) : jsonResponse({ error: "Storage is not configured" }, 503);
    }
    const assetMatch = url.pathname.match(/^\/api\/assets\/([^/]+)$/);
    if (request.method === "GET" && assetMatch) {
      if (!authorized(request, env)) return unauthorized();
      return env.ASSETS_R2 ? getAsset(assetMatch[1], env) : jsonResponse({ error: "Storage is not configured" }, 503);
    }
    const receiptMatch = url.pathname.match(/^\/api\/receipts\/([^/]+)$/);
    if (request.method === "GET" && receiptMatch) {
      if (!authorized(request, env)) return unauthorized();
      return env.ASSETS_R2 ? getReceipt(receiptMatch[1], env) : jsonResponse({ error: "Storage is not configured" }, 503);
    }
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not found", { status: 404 });
  },
};
