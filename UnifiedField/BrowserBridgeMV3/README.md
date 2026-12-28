# HeavenzFire MV3 Browser Bridge + Unified Field Online Fleet

## Binding decisions
- Browser approval is ALL domains: manifest host_permissions is ["<all_urls>"]. No domain allowlist is implemented.
- Only credential-free HTTP(S) URLs are operable. chrome://, file://, data:, javascript:, extension pages and other non-web schemes are excluded or denied.
- Existing signed-in Chrome tab sessions are used in place. No cookies, passwords, tokens, headers, storage, form values, or page globals are read.
- Unified Field's 10,000 workers are ONLINE logical remote workers. Local workers are capped at 8 registered and 4 active.

## Architecture / data flow
MCP client stdio -> local Node MCP server -> loopback-only WebSocket with exact extension-origin validation + HMAC challenge -> MV3 background worker -> Chrome tabs/scripting APIs -> visible-text-only content adapter. Online fleet coordinator is a separate authenticated service tracking remote worker registration, heartbeats, leases, 64 shards, routing, bounded queueing and failures.

## File tree
- manifest.json: MV3, host_permissions ["<all_urls>"].
- background.js: list/read/navigate, HTTP(S) checks, redirect checks, local counters, reconnect.
- content.js: reads only document.body.innerText and document.title.
- options.html/js: local bridge secret pairing.
- server.cjs: stdio MCP and loopback WebSocket server; list_tabs/read_tab/navigate_tab.
- fleet.cjs: online 10k fleet model and local 8/4 caps.
- online-coordinator.cjs: authenticated online worker API and local cap endpoints.
- policy.test.cjs, fleet.test.cjs, server.test.cjs, bridge.integration.test.cjs, online-coordinator.test.cjs.
- scale-soak.cjs: online 10k logical registration + heartbeat harness.
- OBSERVABILITY.md: metrics definitions and measured-vs-target rules.

## Install / run
Requirements: Chrome stable and Node.js >=20.18.
```powershell
cd UnifiedField/BrowserBridgeMV3
npm install
npm test
npm run soak:online
```
1. Open chrome://extensions, enable Developer mode, select Load unpacked, choose this directory, and copy the generated extension ID.
2. Open Extension details > Extension options. Save a random 32+ character pairing secret.
3. In the MCP host environment set:
```powershell
$env:HF_EXTENSION_ID = "<exact-32-character-extension-id>"
$env:HF_BRIDGE_TOKEN = "<same-random-32+-character-secret>"
node server.cjs
```
4. Configure the MCP client to launch this as a stdio server. Do not proxy stdio onto a network socket.
5. Optional online coordinator:
```powershell
$env:HF_ONLINE_FLEET_TOKEN = "<separate-32+-character-secret>"
$env:HF_ONLINE_FLEET_HOST = "127.0.0.1"
node online-coordinator.cjs
```
Remote workers require a trusted TLS reverse proxy, network restrictions, token rotation, and durable shared storage before multi-instance production.

## MCP tools
- list_tabs {} -> HTTP(S) tabs only.
- get_metrics {} -> browser-local read/navigation/denial counters.
- read_tab {tabId} -> visible body text, max 50,000 characters.
- navigate_tab {tabId,url} -> navigates an existing tab and returns final URL / redirect flag.
All failures return structured error codes.

## Online fleet API
Every request requires Authorization: Bearer <online fleet token>.
- POST /v1/register {workerId,capabilities}
- POST /v1/heartbeat {workerId}
- POST /v1/route {task:{id,capabilities}}
- POST /v1/complete {workerId,failed}
- GET /v1/metrics
Local cap verification endpoints: POST /v1/local/register, /v1/local/start, /v1/local/stop.
The coordinator is a single-process in-memory reference implementation, not a production HA registry. Multi-node deployment needs durable lease storage, partition ownership, idempotent task claims, and coordinated shard rebalancing.

## Capacity / degradation
- Online target: 10,000 logical remote registrations, 64 stable hash shards, 30-second heartbeat leases, one active task per worker, queue cap 2,000.
- Local hard caps: 8 registered / 4 active. Excess attempts are rejected and counted; local auto-scaling to 10k is prohibited.
- Admission stops at cap; bounded queue rejects overflow; expired leases mark workers failed; reconnect uses stable IDs.
- Initial sizing hypothesis: coordinator 2 vCPU / 1 GiB RAM, subject to soak measurements. These are not measured guarantees.

## Security / privacy
No cookies, webRequest, debugger, or native-messaging credentials permissions. Content adapter never reads password fields, forms, web storage, IndexedDB, cookies, headers or page globals. No auth bypass, bot-check bypass, or login automation. All HTTP(S) domains are approved by the owner; redirect destinations are revalidated against supported URL schemes, not a domain allowlist. Loopback WebSocket requires exact extension origin and HMAC nonce proof; frame size and request timeout are bounded. Metrics remain local; no analytics egress.

## Tests and soak
```powershell
npm test
npm run soak:online
node scale-soak.cjs 10000
```
The soak script measures logical registration and heartbeat loops. A production 24-hour soak should additionally inject worker crashes, delayed heartbeats, duplicate reconnects, shard skew, task timeout, network partitions and coordinator restart; compare memory/CPU, queue depth and p95/p99 registration/heartbeat latency against predeclared budgets.
