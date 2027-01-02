# HeavenzFire MV3 Browser Bridge + Unified Field Online Fleet

## Binding decisions
- Browser approval is ALL domains: manifest host_permissions is ["<all_urls>"]. No domain allowlist is implemented.
- Only credential-free HTTP(S) URLs are operable. chrome://, file://, data:, javascript:, extension pages and other non-web schemes are excluded or denied.
- Existing signed-in Chrome tab sessions are used in place. No cookies, passwords, tokens, headers, storage, form values, or page globals are read.
- The 10,000-worker limit describes logical online registry entries, not 10,000 independent agents or conscious minds. Local workers are capped at 8 registered and 4 active.

## Architecture / data flow
MCP client stdio -> local Node MCP server -> loopback-only WebSocket with exact extension-origin validation + HMAC challenge -> MV3 background worker -> Chrome tabs/scripting APIs -> visible-text-only content adapter. Online fleet coordinator is a separate authenticated service tracking remote worker registration, heartbeats, leases, 64 shards, routing, bounded queueing and failures.

## File tree
- manifest.json: MV3, host_permissions ["<all_urls>"].
- background.js: list/read/navigate, HTTP(S) checks, redirect checks, local counters, reconnect.
- content.js: reads only document.body.innerText and document.title.
- options.html/js: local bridge secret pairing.
- server.cjs: stdio MCP and loopback WebSocket server; list_tabs/read_tab/navigate_tab plus capture_browser_evidence (loopback CDP, schema-only).
- fleet.cjs: deterministic 64-shard registry, stable worker-role assignment, 10k online registry cap, and local 8/4 caps.
- online-coordinator.cjs: authenticated registration, heartbeat, task claim/ack, cross-check/grading, metrics, and local cap endpoints.
- swarm-coordinator.cjs: fail-closed ternary admission and hash-chained append-only evidence using the shared FieldCore modules.
- policy.test.cjs, fleet.test.cjs, server.test.cjs, bridge.integration.test.cjs, online-coordinator.test.cjs, swarm-coordinator.test.cjs, swarm-api.test.cjs.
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
5. For Gemini CLI, the project `.gemini/settings.json` registers both `heavenzfire-browser` and `heavenzfire-knowledge`. Set `HF_EXTENSION_ID` to the exact unpacked extension ID and `HF_BRIDGE_TOKEN` to the same random 32+ character pairing secret in the Gemini CLI process environment. `HF_CDP_ENDPOINT` is optional and defaults to loopback Chrome CDP at port 9222. The actual secret belongs only in the local process environment, never in `.env.example` or Git.
5. Optional online coordinator:
```powershell
$env:HF_ONLINE_FLEET_TOKEN = "<separate-32+-character-secret>"
$env:HF_ONLINE_FLEET_HOST = "127.0.0.1"
$env:HF_ONLINE_FLEET_EVIDENCE_PATH = "<writable-persistent-path>/online-fleet.jsonl"
node online-coordinator.cjs
```
Task admission returns HTTP 503 unless `HF_ONLINE_FLEET_EVIDENCE_PATH` names a writable append-only ledger. Remote workers require a trusted TLS reverse proxy, network restrictions, token rotation, and durable shared storage before multi-instance production.

## Launch through the HeavenzFire Gemini project

From the repository root, install the pinned BrowserBridge dependency once:

```powershell
npm ci --prefix UnifiedField/BrowserBridgeMV3
```

Load the unpacked extension in Chrome and complete the owner-controlled pairing steps below. Then set the exact generated extension ID in `HF_EXTENSION_ID` and the same 32+ byte secret saved in Extension Options in `HF_BRIDGE_TOKEN`, both in the local Gemini CLI process environment. Start Gemini CLI from the repository root; `.gemini/settings.json` invokes `tools/mcp-launcher.cjs browser`, which resolves the server/package working directory and validates pairing before startup. Missing or unresolved values fail closed. The launcher never creates, rotates, or stores credentials.

The separate `heavenzfire-browser-platform` MCP entry starts the owned Playwright Browser Platform in local loopback mode and exposes its 13 tools. Install its dependencies and Chromium first using `UnifiedField/BrowserPlatform/Install-HeavenzFire-Browser.ps1`. The launcher does not start an online deployment.

## MCP tools
- list_tabs {} -> HTTP(S) tabs only.
- get_metrics {} -> browser-local read/navigation/denial counters.
- read_tab {tabId} -> visible body text, max 50,000 characters.
- navigate_tab {tabId,url} -> navigates an existing tab and returns final URL / redirect flag.
- capture_browser_evidence {maxTargets?} -> read-only CDP snapshot; endpoint defaults to http://127.0.0.1:9222/json/version and can be overridden with HF_CDP_ENDPOINT. It captures origins, quota and IndexedDB schema only.
All failures return structured error codes. Feed the returned records to Knowledge Fabric's ingest_browser_evidence_records MCP tool; its strict schema gate rejects private or unknown fields.

## Online fleet API
Every request requires Authorization: Bearer <online fleet token>.
- POST /v1/register {workerId,capabilities}
- POST /v1/heartbeat {workerId}
- POST /v1/route {task:{id,capabilities}}
- POST /v1/complete {workerId,failed}
- POST /v1/work {work:{id,action,payload,evidence}}
- POST /v1/claim {workerId}
- POST /v1/ack {workerId,taskId,artifactHash,summary}
- POST /v1/review {taskId,reviewerId,targetRoleId,verdict,score,summary}
- POST /v1/grade {taskId}
- POST /v1/sweep {}
- GET /v1/metrics
Local cap verification endpoints: POST /v1/local/register, /v1/local/start, /v1/local/stop.
`/v1/work` accepts only defensive-analysis, de-escalation, child-protection review, evidence-validation, and test-validation actions. Missing/incomplete evidence abstains; denied actions are not scheduled. Each admitted work item creates 16 role tasks. Workers claim only their stable assigned role, acknowledge with an artifact SHA-256 and bounded summary, and four distinct review roles cross-check work. The deterministic grade tallies reviewer-submitted verdicts/scores; it is not semantic proof of truth. A true grade requires all 16 role acknowledgements and all four reviews; false findings fail the grade and incomplete evidence remains unknown.

The coordinator is a single-process in-memory reference implementation; only the evidence ledger is append-only across restarts. Registry, task, and lease state is not durable, and there is no remote worker deployment in this repository. Do not equate registrations or harness receipts with independent workers. Multi-node production needs durable lease/task storage, partition ownership, idempotent claims, and coordinated shard rebalancing.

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
node scale-soak.cjs 16
node scale-soak.cjs 144
node scale-soak.cjs 288
node scale-soak.cjs 576
node scale-soak.cjs 1000
node scale-soak.cjs 10000
```
The current soak script measures in-memory registration and heartbeat loops only. It does not launch independent remote workers, run tasks, collect acknowledgements, or create worker artifacts. A production 24-hour remote soak must add those observations plus crash injection, delayed heartbeats, duplicate reconnects, shard skew, task timeout, network partitions and coordinator restart; compare memory/CPU, queue depth and p95/p99 latency against predeclared budgets.
