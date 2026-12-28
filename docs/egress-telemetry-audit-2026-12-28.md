# Egress / telemetry / Copilot audit — 2026-12-28 (evidence only)

Scope audited: `UnifiedField/PeerLink/heavenzfire-mcp.cjs`,
`tool-adapters.cjs`, `UnifiedField/BrowserBridgeMV3/{background.js,server.cjs}`,
`.github/` workflows (grep), PeerLink/Bridge docs.

## Findings (measured by grep, this commit)
- Copilot/Microsoft: **0** references in workflows or runtime code.
  Only mentions are docs explicitly stating workers are *not* Copilot sessions.
  No Copilot launch/assign/rely path added. Permanent ban preserved.
- Telemetry/analytics SDKs (posthog/segment/sentry/mixpanel/amplitude/GA/gtag):
  **0** in audited runtime code. One `telemetry_added: false` literal.
- Hardcoded egress hosts in audited code: `127.0.0.1` (loopback bridge/MCP),
  `www.bing.com` (web_search), frame-allowlist domains (bing/google/github/
  wikipedia/instagram/meta.ai — iframe only, text is server-rendered),
  `chatgpt.com` (CORS allow-origin). All other fetches are to
  owner/tool-supplied URLs, robots-checked, private hosts blocked.
- Adapter native work: DNS/TLS/TCP/HTTP only to the scoped target;
  cloud adapters read credential *names/presence only*, never values;
  secret scans return file+pattern, never matched values.
- MV3 bridge: WebSocket to `ws://127.0.0.1:18796` only, exact extension
  origin + HMAC pairing, no cookies/storage/form values read.

## Not done / cannot claim
- Unknown-access revocation on Zachary's accounts/machines: **not performed**
  (no access from here; evidence-only audit). Zachary revokes in
  GitHub Settings → Applications / Sessions and Chrome extensions page.
- Whole-repo (291 repos) and local-machine process audit: not in scope here.
