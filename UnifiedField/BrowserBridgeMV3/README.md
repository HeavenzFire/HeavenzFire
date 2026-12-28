# HeavenzFire MV3 Browser Bridge + Unified Field Online Fleet

## Binding decisions
- Owner-approved browser scope: all HTTP(S) domains. The extension manifest uses `host_permissions: ["<all_urls>"]`; there is no domain allowlist.
- Browser-internal schemes (chrome://, file://, data:, javascript:, extension pages) are not treated as web tabs and are excluded/denied.
- Website authentication remains inside Chrome's existing tab session. No cookies, passwords, tokens, headers, storage, form values, or page globals are read.
- Unified Field's 10,000 workers are ONLINE logical remote workers. Local execution is explicitly capped at 8 registered and 4 active workers.

## Architecture / data flow
1. MCP client launches `server.cjs` over stdio.
2. Local MCP server binds a WebSocket bridge only to 127.0.0.1:18796. It checks the exact Chrome extension origin and performs HMAC challenge-response using a 32+ byte local pairing secret.
3. MV3 background service worker receives list/read/navigate requests and calls Chrome tabs/scripting APIs.
4. The content adapter is injected on demand and returns only visible body innerText, title and current URL. It does not inspect controls or browser storage.
5. The independent online coordinator tracks remote worker IDs, capability sets, leases, shards, routing, bounded queueing and failure state. Remote deployment must put authenticated TLS in front of the coordinator; never expose the unauthenticated dev listener publicly.

## Files
- manifest.json: MV3 permissions; all URLs are explicitly owner-approved.
- background.js: browser operations, runtime scheme checks, counters, reconnect.
- content.js: visible-text-only adapter.
- options.html/js: pairing secret UI.
- server.cjs: stdio MCP + loopback WebSocket.
- fleet.cjs: online 10k registry and low local cap model.
- online-coordinator.cjs: authenticated HTTP API for online fleet registration/heartbeat/routing/completion/metrics.
- *.test.cjs: policy, MCP validation, online fleet and coordinator tests.
- scale-soak.cjs: logical online registration soak harness.

## Install / run
Requirements: Chrome current stable; Node.js >=20.18.
```powershell
cd UnifiedField/BrowserBridgeMV3
npm install
npm test
npm run soak:online
```
1. In Chrome open chrome://extensions, enable Developer mode, choose Load unpacked, select this directory. Copy the extension ID.
2. Open extension Details > Extension options. Generate a random 32+ character pairing secret and save it.
3. Set environment variables in the MCP host process:
```powershell
$env:HF_EXTENSION_ID = "<32-character-extension-id>"
$env:HF_BRIDGE_TOKEN = "<same-random-32+-character-secret>"
node server.cjs
```
4. Configure the MCP client to launch this command as a stdio server. Do not expose stdio through a network proxy.
5. Optional online coordinator (separate service):
```powershell
$env:HF_ONLINE_FLEET_TOKEN = "<separate-32+-character-secret>"
$env:HF_ONLINE_FLEET_HOST = "127.0.0.1"
node online-coordinator.cjs
```
For remote workers, terminate TLS at a trusted reverse proxy, restrict network access, rotate credentials, and use a durable shared registry before multi-instance production deployment.

## Online fleet API
- POST /v1/register {workerId, capabilities}
- POST /v1/heartbeat {workerId}
- POST /v1/route {task:{id,capabilities}}
- POST /v1/complete {workerId,failed}
- GET /v1/metrics
All require Authorization: Bearer <online fleet token>. The included coordinator is a single-process reference implementation with in-memory state, not a high-availability distributed database. For multi-node production, persist leases and worker state in a transactional store and partition by the stable 64-way shard function.

## Capacity policy
- Online target: 10,000 registered logical workers across 64 shards; worker leases default to 30 seconds; bounded pending queue defaults to 2,000; each worker receives at most one active task in this reference model.
- Local hard cap: 8 registered, 4 active. Excess registration and activation are rejected; there is no auto-scaling path from local to 10k.
- Degrade before saturation: stop admission at caps, queue only to bounded depth, return explicit backpressure, expire stale leases, and reconnect workers with the same stable ID.
- Resource limits: deploy online coordinator with container CPU/memory quotas and per-worker task timeouts; production target starting point is 2 vCPU / 1 GiB coordinator, 64 shard partitions, and 30-second leases. These are sizing hypotheses to benchmark, not measured guarantees.

## Security / privacy
- No cookies permission; no webRequest permission; no debugger permission; no native host credential access.
- No content-script access to password inputs, forms, localStorage, sessionStorage, IndexedDB, cookies, headers, or JS globals.
- The extension uses the user's already authenticated tab in place. It does not bypass login, bot checks, paywalls, or site authorization.
- Every operation validates that the target/current/final tab URL is a credential-free HTTP(S) URL. Redirects are allowed across all HTTP(S) domains because the owner explicitly approved all domains; non-web schemes fail closed.
- The local MCP WebSocket binds loopback only, verifies exact extension origin, uses nonce-based HMAC, bounded frames, timeouts, and structured errors. The HMAC secret is not sent to content scripts.
- Observability is local counters only. No telemetry or page contents are sent to an external analytics service.

## Counts report semantics
Counters are exposed by the online coordinator metrics endpoint and browser-local `bridgeCounts` storage. Zero means measured zero only after running the service; before execution, values are UNMEASURED. The 10k target is a capacity target, not a reported live fleet.
