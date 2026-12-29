// Fixed-purpose Cloudflare relay. No arbitrary shell, URL, tool, or repository dispatch.
const enc = new TextEncoder();
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});
function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  let mismatch = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) mismatch |= (a.charCodeAt(i % a.length) || 0) ^ (b.charCodeAt(i % b.length) || 0);
  return mismatch === 0;
}
async function sign(secret, payload) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(payload)));
  return [...bytes].map(x => x.toString(16).padStart(2, '0')).join('');
}
export async function handleOwnedDispatch(request, env) {
  const url = new URL(request.url);
  if (request.method === 'GET' && url.pathname === '/health') return json({ status: 'ok' });
  if (request.method !== 'POST' || url.pathname !== '/v1/dispatch') return json({ error: 'not_found' }, 404);
  const auth = request.headers.get('authorization') || '';
  if (!constantTimeEqual(auth, `Bearer ${env.EDGE_BEARER_TOKEN || ''}`)) return json({ error: 'unauthorized' }, 401);
  if (!env.ZDH_RELAY_URL || !env.ZDH_RELAY_HMAC_SECRET) return json({ error: 'dispatch_not_configured', accepted: false }, 503);
  let raw;
  try { raw = await request.text(); } catch { return json({ error: 'invalid_body' }, 400); }
  if (enc.encode(raw).byteLength > 4096) return json({ error: 'payload_too_large' }, 413);
  let input;
  try { input = JSON.parse(raw); } catch { return json({ error: 'invalid_json' }, 400); }
  if (!input || input.operation !== 'inference' || typeof input.sourceSha !== 'string' ||
      !/^[a-f0-9]{40}$/.test(input.sourceSha) || typeof input.idempotencyKey !== 'string' ||
      !/^[A-Za-z0-9._:-]{8,128}$/.test(input.idempotencyKey)) return json({ error: 'invalid_dispatch_contract' }, 400);
  const payload = JSON.stringify({ operation: 'inference', sourceSha: input.sourceSha, idempotencyKey: input.idempotencyKey });
  let relay;
  try { relay = new URL(env.ZDH_RELAY_URL); } catch { return json({ error: 'relay_not_configured' }, 503); }
  if (relay.protocol !== 'https:') return json({ error: 'relay_must_use_https' }, 503);
  try {
    const response = await fetch(relay, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-heavenzfire-signature': await sign(env.ZDH_RELAY_HMAC_SECRET, payload), 'idempotency-key': input.idempotencyKey },
      body: payload,
      signal: AbortSignal.timeout(8000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) return json({ error: 'relay_rejected', accepted: false, relayStatus: response.status }, 502);
    return json({ accepted: result.accepted === true, executionStarted: result.executionStarted === true, jobId: result.jobId || null }, 202);
  } catch { return json({ error: 'relay_unavailable', accepted: false }, 503); }
}
export default { fetch: handleOwnedDispatch };
