const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

function constantTimeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  let mismatch = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    mismatch |= (left.charCodeAt(i % Math.max(left.length, 1)) || 0) ^
      (right.charCodeAt(i % Math.max(right.length, 1)) || 0);
  }
  return mismatch === 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "owned-floor-edge", dispatch_configured: Boolean(
        env.HF_DISPATCH_TOKEN && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY &&
        env.ZDH_DISPATCH_URL && env.ZDH_DISPATCH_TOKEN
      ) });
    }
    if (request.method !== "POST" || url.pathname !== "/v1/dispatch") {
      return json({ ok: false, error: "not_found" }, 404);
    }
    if (!env.HF_DISPATCH_TOKEN || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY ||
        !env.ZDH_DISPATCH_URL || !env.ZDH_DISPATCH_TOKEN) {
      return json({ ok: false, error: "dispatch_not_configured" }, 503);
    }
    if (!constantTimeEqual(request.headers.get("authorization") || "", "Bearer " + env.HF_DISPATCH_TOKEN)) {
      return json({ ok: false, error: "unauthorized" }, 401);
    }
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 65536) return json({ ok: false, error: "payload_too_large" }, 413);
    let body;
    try { body = await request.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
    if (!body || typeof body.request_id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.request_id) ||
        typeof body.created_at !== "string" || typeof body.agent_id !== "string" ||
        typeof body.model !== "string" || !["inference", "health_check"].includes(body.task)) {
      return json({ ok: false, error: "invalid_dispatch_contract" }, 400);
    }
    const created = Date.parse(body.created_at);
    if (!Number.isFinite(created) || Math.abs(Date.now() - created) > 300000) {
      return json({ ok: false, error: "stale_request" }, 401);
    }
    const claim = await fetch(env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/rpc/claim_dispatch", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY
      },
      body: JSON.stringify({ p_request_id: body.request_id })
    });
    if (!claim.ok) return json({ ok: false, error: "ledger_claim_unavailable" }, 503);
    if (await claim.json() !== true) return json({ ok: false, error: "duplicate_request" }, 409);
    const upstream = await fetch(env.ZDH_DISPATCH_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + env.ZDH_DISPATCH_TOKEN,
        "idempotency-key": body.request_id
      },
      body: JSON.stringify(body)
    }).catch(() => null);
    if (!upstream) return json({ ok: false, error: "zdh_dispatch_unreachable", request_id: body.request_id }, 503);
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: { "content-type": upstream.headers.get("content-type") || "application/json", "cache-control": "no-store" }
    });
  }
};
