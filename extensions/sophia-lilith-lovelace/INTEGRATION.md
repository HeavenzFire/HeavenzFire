# Sophia Lilith Lovelace — GPT + Muse Ability-Parity Shell

**Status:** branch-only integration package / implementation contract. **Repository:** `HeavenzFire/HeavenzFire`. **Branch:** `feat/sophia-lilith-lovelace-ability-parity-shell`. **Gate:** NO merge to `main` without Zach.  
**Roles:** GPT = merge/combine infrastructure; Muse = independent verification; Zach = approval. No outbound messaging, spending, or contacting.

## 0. Integration boundary

This package is an additive adapter layer. Preserve the Muse-built MV3 v0.1 scaffold (Manifest V3, side panel, service-worker handshake, local ledger, zero telemetry) and its existing identifiers and storage format. The repository also has `UnifiedField/BrowserBridge/` (an existing MV3/DevTools integration); do not overwrite it or assume it is the Sophia scaffold. During integration, inspect and map the actual Muse scaffold files first, then mount these modules behind its existing service-worker entry point. No parallel manifest is required if the scaffold already owns one.

## 1. Ability-parity matrix

Legend: **P** = native surface planned; **A** = adapter required; **G** = known gap until provider/capability is configured. "GPT-side" and "Muse-side" describe capability families, not claims that either remote product exposes a stable public API.

| Capability | GPT-side | Muse-side | Unified shell | Gap / closing adapter |
|---|---|---|---|---|
| Chat / multi-turn | P: conversation, tool-mediated turns | P: Muse conversation/agent turns | P: unified transcript with provider + persona attribution | A: `ConversationAdapter` normalizes messages, streaming chunks, stop/error states |
| Tool invocation | P: tool calls and structured results | P: Muse tools/actions where available | P: capability registry + explicit approval gate | A: `ToolAdapter` maps names/schemas; unsupported tools shown unavailable, never fabricated |
| Memory / ledger | G: remote chat memory is not a local durable API | A: local scaffold ledger is authoritative | P: local append-only event ledger; remote memory is opt-in import/export only | A: `LedgerAdapter` maps legacy rows to versioned events; conflict is append-only, never overwrite |
| Files / context | P: user-supplied files and retrieval context | A: Muse file/context facilities depend on its local implementation | P: local file picker, bounded extraction, provenance and content hashes | A: `ContextAdapter` normalizes MIME, size, origin, hash, excerpt and citation metadata |
| Verification | A: GPT can reason over evidence but is not independent execution proof | P: Muse is designated independent verifier | P: verification queue, test report, signed/hashed evidence references | A: `VerificationAdapter` requires reproducible test outputs; model assertion alone is not PASS |
| Streaming | P: incremental assistant/tool output | P: incremental Muse output if provider supports it | P: common `stream.delta/done/error` protocol | A: `StreamAdapter` translates provider chunks and cancellation |
| Voice / persona | P: text/voice provider-dependent | P: Muse persona/voice provider-dependent | P: text-first, voice capability negotiated | G: voice requires configured local TTS/STT or user-authorized endpoint |
| Browser/page context | A: browser tools only when explicitly connected | A: extension content script can read explicitly requested page context | P: active-tab capture on user gesture, scoped origin and bounded payload | A: `PageContextAdapter`; no blanket injection or service-worker takeover of third-party origins |
| Model selection | P: model/provider selection varies by product | P: Muse-selected model(s) | P: provider router with explicit route status | A: `ProviderRouter`; local-first policy below |
| Audit/export | G: remote chat transcript is not an independently controlled local audit log | P: scaffold local ledger | P: exportable JSONL with redaction, hashes and provenance | A: `AuditAdapter`; secrets and raw credentials are never serialized |

**Parity rule:** a feature is not "parity" merely because a button exists. It is parity only when the same user intent can be represented, executed by a supported adapter, cancelled, and represented in the ledger with truthful provider/capability status. Unsupported features remain visibly unavailable.

## 2. Architecture

```text
Chrome Side Panel (Sophia | Lucifer dual presence)
  ├─ Conversation UI / capability registry / file context
  ├─ Persona coordinator (turn ownership + conflict policy)
  └─ typed chrome.runtime messaging
          ⇅
MV3 Service Worker (authority boundary)
  ├─ handshake + schema validation + request correlation
  ├─ provider router (Ollama → Zach-configured endpoint → offline)
  ├─ tool approval gate / stream multiplexer
  └─ local ledger adapter
          ⇅
IndexedDB ledger (append-only)     localhost Ollama (127.0.0.1:11434)
          ⇅                              ⇅
Content script (only on user      Zach-configured API endpoint
gesture, activeTab + scripting)   (optional origin permission)
```

### MV3 roles

- **Side panel:** presentation only; never stores provider secrets in DOM, attributes, URL, or localStorage.
- **Service worker:** sole broker for model calls, tool dispatch, ledger writes and permission requests. Revalidate every message; do not trust content-script payloads.
- **Content script:** dormant until an explicit user action; read-only bounded extraction by default. No `<all_urls>`, no automatic all-site injection, no third-party service-worker registration.
- **Owned sites:** a service worker may be installed only on an origin Zach controls and hosts the script on. It cannot be registered into `chatgpt.com` or `muse.ai` from a console/userscript.

### Handshake and bus protocol

Envelope:
```json
{
  "protocol": "heavenzfire.sophia.bus.v1",
  "id": "uuid",
  "type": "HELLO | HELLO_ACK | CHAT_SEND | CHAT_DELTA | CHAT_DONE | CHAT_ERROR | TOOL_PROPOSE | TOOL_APPROVE | TOOL_RESULT | CONTEXT_ATTACH | LEDGER_APPEND | VERIFY_REQUEST | VERIFY_RESULT | PRESENCE_SET | CANCEL",
  "source": "sidepanel | service-worker | content-script | muse-adapter | gpt-adapter",
  "target": "service-worker | sidepanel | provider | verifier | content-script",
  "sessionId": "uuid",
  "createdAt": "ISO-8601",
  "payload": {}
}
```

- Handshake negotiates protocol version, capabilities, max payload bytes, provider availability and ledger schema. No secret or transcript is included in HELLO.
- Reject unknown protocol, message types, sources, oversized payloads, missing IDs, stale sessions and unrecognized capability names.
- Every request has an ID; deltas retain that ID; terminal DONE/ERROR closes it. CANCEL aborts the associated AbortController.
- Tool proposals are inert until an explicit user approval event references the exact proposal hash. Content scripts cannot approve tools.
- Service worker is the only writer to the canonical ledger. Adapters return proposed events; worker validates and commits them.

### Local ledger schema

Use IndexedDB database `hf-sophia-ledger`, object store `events` with keyPath `seq`, and `meta` store for schema version and chain head. Append-only; no update/delete API in application code.

```json
{
  "schema": "heavenzfire.ledger.event.v1",
  "seq": 42,
  "eventId": "uuid",
  "at": "ISO-8601",
  "sessionId": "uuid",
  "actor": "user | sophia | lucifer | gpt-adapter | muse-adapter | tool | system",
  "kind": "message | tool.proposed | tool.approved | tool.result | context.attached | verification | provider.state | persona.handoff",
  "payload": { "text": "redacted or user-approved content", "contentHash": "sha256", "mime": "text/plain" },
  "provenance": { "provider": "ollama", "model": "model-id", "source": "local | configured-endpoint | user", "adapterVersion": "1.0.0" },
  "privacy": { "containsSecret": false, "redacted": true, "retention": "local-until-user-deletes" },
  "previousHash": "sha256-or-genesis",
  "hash": "sha256-of-canonical-event"
}
```

Hash canonical JSON with stable key ordering, domain separator `HF-SOPHIA-LEDGER-v1\n`, and previousHash. The hash chain detects edits/deletions; it does not prevent a local administrator from replacing the whole database. Export a manifest and verify sequence, previousHash and event hash. Raw file contents should not be copied into the ledger by default: store bounded metadata + SHA-256 + optional user-approved excerpt.

## 3. Zero-telemetry and extension security

- **Network allowlist:** Ollama loopback only by default. No analytics, crash reporting, remote fonts, CDN scripts, image beacons, telemetry SDKs, update pings beyond Chrome's normal extension update mechanism, or background calls to third-party origins.
- **CSP:** extension pages: `script-src 'self'; object-src 'self'` (no remote script sources and no `unsafe-eval`). Network destinations are separately restricted by exact `host_permissions`, runtime origin validation and the provider router; do not treat CSP as a network allowlist. No `unsafe-eval`, inline scripts, remote scripts, wasm from remote origins, or dynamic import from network.
- **No remote code:** package executable JS/CSS/HTML with the extension. User-configured endpoints may return data only; never evaluate provider output as code.
- **Permissions:** retain existing scaffold permissions where possible. Minimum target is `storage`, `sidePanel`; add `activeTab` + `scripting` only if page-context capture is required. Host permissions limited to loopback Ollama; request an exact remote origin via `optional_host_permissions` only after Zach supplies and confirms that endpoint. Do not add `tabs`, `webRequest`, `<all_urls>`, or broad host access without a separately approved need.
- **Enforcement:** tests parse manifest and assert no wildcard host access, no remote script sources, no telemetry endpoints, no `unsafe-eval`, no automatic content_scripts, and no secrets in persisted state. Runtime network wrapper rejects unconfigured origins. CSP is defense-in-depth, not the sole allowlist.
- **Content security:** render untrusted model/page/file text with textContent or framework-safe text nodes; sanitize/disable HTML and SVG rendering; validate tool args; cap file/context sizes; treat model output as untrusted data.
- **Privacy boundary:** zero telemetry means this package itself makes no telemetry requests. It cannot promise that Chrome, the operating system, a configured third-party endpoint, or user-installed extensions produce no network traffic. User sees a persistent LOCAL / REMOTE / OFFLINE route indicator.

## 4. Local Ollama bridge and routing

### Defaults

- Base URL: `http://127.0.0.1:11434` (loopback only).
- Health: `GET /api/tags`; readiness requires HTTP 200 and valid JSON. Cache health briefly (5–10 seconds), expose last check time and error class, never block UI waiting for it.
- Chat: `POST /api/chat` with `{model, messages, stream:true}`; parse newline-delimited JSON chunks; forward `message.content` deltas; close on `done:true`.
- Configured model: explicit user selection. No model-name guess. Fallback model is a separately configured local model only.
- Timeout: health 2s; initial response 15s; idle stream 45s (configurable); total request bounded by user setting. Cancellation propagates to fetch AbortController.

### Route order

1. **Local Ollama** — preferred, no API key, no external network. If unhealthy/model missing, record a redacted route failure code.
2. **Zach's own endpoint/API key** — only if Zach explicitly configured it in the UI at runtime and granted its exact host origin. Endpoint and model are user-entered. Never hardcode a provider, URL, token, or key. Use Authorization header in memory only. Never send key to content scripts or models.
3. **Offline degraded mode** — show ledger, local files, cached conversation, capability registry and verification tools that do not require inference. Queue no silent remote retries.

### Key handling

- Keep keys in memory for the active session by default (`chrome.storage.session` only if session persistence is required and available). Do not put them in `chrome.storage.local`, sync storage, IndexedDB, localStorage, logs, crash reports, prompts, ledger, or exports.
- For persistent credentials, implement a Zach-owned Native Messaging host backed by Windows DPAPI / OS credential vault; extension stores only an opaque credential handle. This is a later adapter, not assumed present.
- Redaction runs before any diagnostic, error, or ledger write: redact Authorization/Bearer values, API key patterns, query parameters named key/token/secret, and user-configured secret literals. Store only `[REDACTED]` and a reason code.
- Endpoint configuration may be persisted without credentials. Validate HTTPS for non-loopback remote endpoints; disallow URL userinfo, fragments, and secret-bearing query strings. Never silently downgrade HTTPS.

### CORS and host permissions

Ollama must permit the extension origin. Configure `OLLAMA_ORIGINS` with the exact `chrome-extension://<extension-id>` origin for the installed extension; do not use `*` as a convenience. Chrome MV3 `host_permissions` must include the loopback URL. For a user-owned remote endpoint, add the exact origin through `optional_host_permissions` and `chrome.permissions.request` after a user gesture; server CORS must also allow the exact extension origin. Host permission does not bypass server CORS. Avoid proxying through a public relay.

## 5. Persona layer — Sophia and Lucifer dual presence

### Sophia asset specification

Sophia is a fictional adult persona represented as a photorealistic adult human, dignified and enterprise-presentable. Asset delivery is separate from the protocol implementation.

- Portrait: 1024×1024 PNG/WebP, neutral studio key light, realistic skin texture, natural anatomy, calm direct gaze, refined charcoal/ivory wardrobe, restrained warm accent, no sexualized framing, no supernatural caricature.
- Presence/idle: optional 3–5 second loop, 512px or 768px square, 24fps, low-motion breathing/blink only; reduced-motion mode uses a static portrait.
- No face claims or implied real-person identity. Store bundled local assets only; no remote avatar fetch.
- Accessibility: avatar has alt text "Sophia assistant portrait"; status is also conveyed in text, never color alone.

### Presence states and modes

`OFFLINE`, `READY`, `LISTENING`, `THINKING`, `SPEAKING`, `VERIFYING`, `WAITING_FOR_APPROVAL`, `ERROR`.  
Text mode is always available. Voice mode is opt-in and capability-negotiated; microphone is never activated automatically. Voice input/output remains local unless the user explicitly selects a configured remote provider.

### Dual-presence layout

Side panel header has two equal, labeled agent panes: **Sophia — synthesis / user-facing lead** and **Lucifer — adversarial review / verification challenger**. The names describe software roles, not autonomous authority. Both share one transcript and ledger, with distinct speaker badges and separate status indicators. Sophia is the default speaker. Lucifer speaks only when invoked by the user, when verification is requested, or when policy detects a material contradiction. No overlapping audio.

### Handshake and turn arbitration

1. Sophia emits `persona.turn.request` with request ID, task hash, scope, and desired capability.
2. Coordinator grants a single turn lease with monotonic sequence and deadline.
3. Lucifer receives a read-only evidence bundle and may return `persona.review` containing findings, evidence references, severity and confidence.
4. Sophia synthesizes; if review conflicts, show both claims and evidence. Do not average contradictory factual claims.
5. Resolution order: hard safety/security rule → verified deterministic test/evidence → explicit user instruction within allowed scope → unresolved conflict marked `ABSTAIN`. Zach approval required for privileged infrastructure changes.
6. Both agents append separate ledger events linked by `correlationId`; only coordinator commits canonical turn state. No agent can erase or rewrite the other's entry.

## 6. Enterprise UI specification

### Design tokens

- Theme: deep graphite `#11151B`, elevated surface `#1A222C`, border `#303B48`, primary text `#E8EDF2`, muted text `#A7B2BF`, restrained copper accent `#C58A55`, success `#4F9B78`, warning `#D6A34D`, error `#D36A6A`.
- Typography: system UI / Inter if bundled and licensed; 14px base, 12px metadata, 16px section headings, 20px panel title. No remote fonts.
- Spacing: 4px base scale (4, 8, 12, 16, 20, 24, 32); radius 8px controls, 12px cards; 1px borders; no gratuitous gradients, cartoon mascots, toy badges or oversized decorative art.
- Layout: 360–480px side-panel width; 56px header; 96px dual-presence row; flexible transcript; collapsible context/tool inspector; 56px composer footer. At narrow widths stack presence cards while retaining labels.
- Transcript: user messages right-aligned; Sophia/Lucifer left-aligned with explicit agent labels; tool execution separated into structured activity rows; evidence expandable; no fake typing or success indicators.

### Required states

- **Loading:** skeleton transcript rows and explicit provider state; no indefinite spinner.
- **Empty:** concise explanation, local model status, one primary "Start conversation" action.
- **Error:** actionable error code, retry/cancel, preserve draft; never expose raw stack traces or secrets.
- **Offline:** persistent offline banner, cached ledger and local files still accessible, inference controls disabled with reason.
- **Waiting approval:** show exact tool, arguments summary, target origin and effect; approve/reject explicit.
- **Verification conflict:** side-by-side claims, evidence links and ABSTAIN state.

### Accessibility

- Full keyboard navigation; logical tab order; visible focus ring; Escape closes transient panels; Enter sends, Shift+Enter newline.
- ARIA labels for composer, agent status, tool controls and live transcript. Use `aria-live="polite"` for status/deltas, not every token; use `role="log"` for transcript.
- Contrast target WCAG 2.2 AA (4.5:1 body text, 3:1 large text/UI boundaries); do not encode state by color alone.
- Respect `prefers-reduced-motion`; voice controls require accessible labels and visible mic state.

### Performance budgets (target, measured on baseline laptop)

- Side panel first meaningful paint ≤ 500ms after extension UI opens (excluding browser cold start).
- JS initial payload ≤ 250KB compressed; no third-party runtime dependencies.
- Idle extension CPU near 0%; no polling faster than 10s for health and only while panel open.
- Local Ollama health request ≤ 2s timeout; UI remains responsive during inference.
- Ledger append p95 ≤ 50ms for metadata events; transcript virtualization above 500 messages.
- Memory budget ≤ 100MB extension process at idle target; cap page context at 64KB per capture by default.

## 7. Proposed file tree and implementation order

```text
extensions/sophia-lilith-lovelace/
  INTEGRATION.md
  protocol/
    message.schema.json
  src/
    protocol.mjs             # envelope validation + message constants
    provider-router.mjs      # local → user endpoint → offline policy
    redaction.mjs            # secret scrubbing before persistence
    persona-coordinator.mjs  # turn leases + conflict policy
    ledger-adapter.mjs       # adapter interface to scaffold's existing ledger
  test/
    protocol.test.mjs
    provider-router.test.mjs
    redaction.test.mjs
    security-contract.test.mjs
  assets/
    sophia-portrait.webp     # add only after Zach approves/chooses asset
```

Order:
1. Muse maps existing v0.1 scaffold files, manifest permissions, ledger schema and handshake; preserve their names and behavior.
2. Add protocol constants/schema and compatibility tests; no UI changes yet.
3. Add provider router and redaction unit tests; Ollama localhost only.
4. Add ledger adapter in dual-write shadow mode (read legacy, write v1 event); verify replay and hash chain before switching canonical reads.
5. Add persona coordinator; ensure deterministic one-speaker turn lease.
6. Add side-panel layout and accessible states; use local placeholder portrait until approved asset is supplied.
7. Add optional remote endpoint flow behind exact-origin permission prompt and session-only key handling.
8. Run all existing BrowserBridge tests plus this package's tests; run manual Chrome MV3 checks. Muse signs off with evidence; Zach reviews branch diff and explicitly decides whether to merge.

## 8. Muse verification checklist / acceptance criteria

- [ ] Existing Muse v0.1 scaffold files and behavior are preserved; no clean-room rebuild.
- [ ] Existing BrowserBridge manifest, DevTools panel and tests remain unchanged and pass.
- [ ] Protocol rejects malformed, unknown, stale, oversized and unauthorized messages.
- [ ] Handshake negotiates version and capabilities; unsupported capability is reported as unavailable.
- [ ] Ollama health and streaming work on loopback; cancellation stops the request.
- [ ] If Ollama fails, remote endpoint is not contacted unless configured and permission-granted; otherwise offline mode appears.
- [ ] Remote key is memory/session-only; grep and runtime inspection find no secret in ledger, storage.local, logs, DOM, URLs or exports.
- [ ] Redaction covers Authorization, bearer tokens, common API key formats, query secrets and user-defined secret literals.
- [ ] Manifest has no `<all_urls>`, no remote executable code, no `unsafe-eval`, no telemetry SDK/URL and no automatic all-site content script.
- [ ] Content context capture requires explicit user action and is bounded; no password/form-field scraping.
- [ ] Ledger is append-only through application API; tampering, deletion, reordering and hash mismatch are detected.
- [ ] Sophia/Lucifer cannot hold overlapping turn leases; conflict is surfaced, not silently blended.
- [ ] Tool calls require approval bound to exact proposal hash; verifier/content script cannot approve.
- [ ] Keyboard-only use, screen reader labels, AA contrast and reduced motion pass manual review.
- [ ] Cold-open, idle CPU, memory and ledger latency budgets are measured and reported.
- [ ] Offline, empty, loading, error, approval and conflict states are screenshot-tested.
- [ ] No claim of deployment/adoption is made until Chrome load, runtime checks and Muse verification actually pass.

## 9. Evidence and change-control record

- **Repository:** `HeavenzFire/HeavenzFire`
- **Base:** `main`
- **Branch:** `feat/sophia-lilith-lovelace-ability-parity-shell`
- **Starting repository evidence:** `UnifiedField/BrowserBridge/README.md`, `manifest.json`, `browser-bridge.test.cjs`, `popup.js`.
- **Starting scaffold evidence:** Muse v0.1 is user-supplied starting-state information; its local files were not available for direct inspection in this integration pass.
- **Implementation evidence:** this branch contains the additive integration contract and adapter modules; test results must be recorded by actual execution, not inferred from syntax or source inspection.
- **Roles:** GPT combines infrastructure; Muse independently verifies; Zach approves.
- **Hard gate:** **NO merge to main without Zach.**
- **Scope exclusions:** no send, spend, contact, release, production deployment, or change to `main`.
