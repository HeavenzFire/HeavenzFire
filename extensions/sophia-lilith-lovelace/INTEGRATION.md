# Sophia Lilith Lovelace — GPT + Muse Ability-Parity Shell

**Status:** branch-only integration package / implementation contract. **Repository:** `HeavenzFire/HeavenzFire`. **Branch:** `feat/sophia-lilith-lovelace-ability-parity-shell`. **Gate:** NO merge to `main` without Zach.  
**Roles:** GPT = merge/combine infrastructure; Muse = independent verification; Zach = approval. No outbound messaging, spending, or contacting.

## 0. Integration boundary

This package is an additive adapter layer. The target branch initially contained the Sophia audio module under `extensions/sophia-mv3/audio/`, but no MV3 manifest, side panel, or service-worker entry point. A branch-local MV3 shell has now been added under `extensions/sophia-mv3/`: `manifest.json`, `service-worker.mjs`, `sidepanel.html`, `sidepanel.mjs`, `sidepanel.css`, and `src/service-worker-core.mjs`. It imports the provider, ledger, and persona adapters from `extensions/sophia-lilith-lovelace/`; the existing audio module and its notes remain untouched. This is a newly wired local-first shell, not evidence that an unavailable Muse scaffold was preserved or independently verified. The shell currently implements the validated panel handshake, local Ollama chat streaming, cancellation, persona turn leasing, and ledger append. Tool approval UI, context capture, remote endpoints, RAG, voice, and independent verification remain unimplemented. The repository also has `UnifiedField/BrowserBridge/` (an existing MV3/DevTools integration); do not overwrite it or treat it as this Sophia shell.

## 1. Ability-parity matrix

Legend: **P** = native surface planned; **A** = adapter required; **G** = known gap until provider/capability is configured. "GPT-side" and "Muse-side" describe capability families, not claims that either remote product exposes a stable public API.

| Capability | GPT-side | Muse-side | Unified shell surface | Gap / adapter |
|---|---|---|---|---|
| Chat / multi-turn | Product-side conversation and tool-mediated turns; no assumed private API | Muse conversation/agent turns | Provider-neutral transcript with actor, provider, model and provenance | `ConversationAdapter` |
| Model routing | Hosted-model capability only when Zach configures a compatible endpoint | Muse model/provider selection where supported | Local-first model catalog and route policy | `InferenceProvider` + `ProviderRouter`; Ollama default, llama.cpp/vLLM optional, Zach endpoint opt-in |
| Open weights | No weights are bundled from hosted products | Locally selected open-weight models | Local model manifest with digest, quantization, context, modalities and license | `ModelManifestAdapter`; each exact weight license reviewed separately |
| Tools / actions | Tool-mediated capabilities; not a stable public GPT API | Muse tools/actions where available | Capability registry, proposal preview, explicit approval and execution receipt | `ToolRegistry` + tool-specific adapters; no ambient permissions |
| Memory / ledger | Remote product memory is not a local durable API | Existing local scaffold ledger is authoritative | Local append-only, hash-chained event log and explicit memory scopes | `LedgerAdapter` + `MemoryStore`; legacy schema dual-read migration |
| Retrieval / RAG | Uploaded context/retrieval experience; no direct private storage API assumed | Muse context facilities depend on local implementation | Local parsers, chunking, embeddings, hybrid/vector retrieval with citations | `ContextAdapter`, `EmbeddingProvider`, `RetrievalProvider`, `VectorStore` |
| File/context handling | User-supplied files and retrieval context | Muse file/context facilities where available | Bounded local file ingest, hashes, provenance and source spans | `ContextAdapter`; no background filesystem sweep |
| Agent orchestration | Tool-mediated reasoning; no assumption of persistent autonomous runtime | Muse agents where available | Bounded, checkpointed local task graph with budgets and cancellation | `AgentRuntime` adapter; no unrestricted shell/browser/network |
| Verification | Reasoning over evidence is not independent execution proof | Muse is designated independent verifier | Deterministic tests, artifact hashes, reproducible evidence and ABSTAIN | `VerificationAdapter`; model assertions alone cannot PASS |
| Streaming / cancellation | Incremental response where provider supports it | Incremental response where provider supports it | Common delta/done/error/cancel protocol | `StreamAdapter` |
| Voice | Voice capability is product/provider-dependent | Muse voice capability is provider-dependent | Optional local STT/TTS; text always available | `SpeechProvider`; explicit mic activation; optional whisper.cpp/Piper subject to asset/license review |
| Browser/page context | Browser tools only when explicitly connected | Content script can read user-selected page context | Active-tab capture on explicit gesture, bounded and provenance-tagged | `PageContextAdapter`; no blanket injection or third-party service-worker takeover |
| Audit/export | Remote transcript is not an independently controlled audit log | Scaffold ledger | Local JSONL export, redaction, provenance and integrity verification | `AuditAdapter`; no credentials/raw secrets in export |
| Supply-chain / licenses | Product-side hosted model licenses not imported as OSS | Muse dependencies audited individually | Pinned code, model, dataset and voice manifests plus SBOM | `ModelManifestAdapter` + license gate; see `OPEN_SOURCE_CONSOLIDATION.md` |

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

### Canonical Sophia asset specification

The canonical reference is defined in [`PERSONA_ASSET_SPEC.md`](./PERSONA_ASSET_SPEC.md). Its invariant appearance is: **long dark hair with purple highlights; violet eyes; tattoo on the anatomical RIGHT arm; choker with a purple gemstone; layered gold chains; sheer purple gown with tasteful opaque underlayers; photorealistic adult human in flesh.** Dignified editorial/enterprise presentation, unmistakably adult.

- Master: 4096×4096 PNG/WebP; full/three-quarter 3072px minimum long edge.
- Side panel: 1024×1024 square; compact 512×512 crop; named crops derived from one approved master.
- Preserve face identity, adult appearance, hair length/highlight placement, violet eyes, right-arm tattoo side/design, gemstone/choker, gold chains and gown color/silhouette across every render.
- Never mirror; never move tattoo to left; no cartoon/anime/doll/childlike/plastic rendering; no sexualized framing; no baked UI.
- Bundle locally; asset manifest records SHA-256, provenance, rights and Zach approval. No remote avatar fetch.
- Zach approves canonical master/hash; Muse performs visual consistency review. No placeholder may be represented as the approved canonical portrait.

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

## 7. Current file tree and remaining implementation order

```text
extensions/sophia-lilith-lovelace/
  INTEGRATION.md
  OPEN_SOURCE_CONSOLIDATION.md
  PERSONA_ASSET_SPEC.md
  assets/asset-manifest.json
  protocol/message.schema.json
  src/
    protocol.mjs
    provider-router.mjs
    redaction.mjs
    persona-coordinator.mjs
    ledger-adapter.mjs
    tool-registry.mjs
    conversation-adapter.mjs
    context-adapter.mjs
  test/
    contracts.test.mjs
    provider-router.test.mjs

extensions/sophia-mv3/
  manifest.json
  service-worker.mjs
  sidepanel.html
  sidepanel.mjs
  sidepanel.css
  src/service-worker-core.mjs
  test/
    manifest.test.mjs
    service-worker-core.test.mjs
  audio/                         # pre-existing; preserved
```

Remaining order:
1. Complete the service-worker boundary with the existing tool registry, exact-proposal approval, and redacted tool receipts; no privileged tool executes without a user gesture and approval.
2. Add explicit bounded context attachment and local retrieval adapters; do not add broad filesystem or page access.
3. Add a real Lucifer review lane backed by a distinct verifier adapter; until then Lucifer is a UI role only, not an independent verifier.
4. Add optional voice only after local asset/model licensing and explicit microphone consent are verified.
5. Load the unpacked extension in an isolated Chrome profile, inspect service-worker errors, run the panel handshake and a real chat through the extension UI. Do not modify Zach's primary Chrome profile during this test.
6. Muse performs independent review against the checklist below and records reproducible evidence. Current Muse verification remains pending.
7. Zach reviews the final branch diff and explicitly decides whether to approve any later merge.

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
- [ ] Sophia/Lucifer cannot hold overlapping turn leases; conflict is surfaced, not silently blended.\n- [ ] Sophia assets match all seven canonical identity anchors and approved master hash; no mirroring or visual drift.\n- [ ] OSS component code licenses and model-weight licenses are separately recorded; SBOM and artifact hashes are present.\n- [ ] Open-source adapters are capability-bounded; no included component adds telemetry, mandatory account, phone-home or unrestricted authority.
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


## 10. Measured implementation status (2026-12-14)

- **Branch head:** `e1e8613a19f875d18b0f2aa212011fea983c6409` at the time of this record; branch-only.
- **Repository comparison at this head:** 28 commits ahead of `main`, 0 behind; 30 changed files.
- **Adapter tests:** `cd extensions/sophia-lilith-lovelace && npm test` — 8 passed, 0 failed.
- **MV3 shell tests:** `cd extensions/sophia-mv3 && npm test` — 6 passed, 0 failed.
- **Static checks:** `node --check` over all package `.mjs` files, manifest JSON parse, and `git diff --check` — passed.
- **Local Ollama health:** `GET http://127.0.0.1:11434/api/tags` — HTTP success; 7 models reported.
- **Live local inference:** ProviderRouter chat through `qwen2.5:0.5b` — returned `READY`.
- **Chrome UI smoke test:** not yet run; extension not installed into the primary Chrome profile. Load-unpacked instructions are in `extensions/sophia-mv3/README.md`.
- **GitHub Actions:** no push-event workflow runs or status checks were returned for the measured branch head.
- **Muse verification:** 0/10 independently verified; Muse review remains outstanding. GPT's tests are not a substitute.
- **Canonical portrait:** no approved master image is bundled; the asset manifest remains an approval template.
- **Release gate:** branch-only. No merge to `main`; Zach approval remains required after Muse verification.


## 11. Adapter and MV3 completion pass (2026-12-14)

- Runtime modules are bundled under `extensions/sophia-mv3/adapters/`; MV3 imports stay inside the extension root.
- Service worker wires ContextAdapter, ConversationAdapter, ToolRegistry, LuciferRuntime and LocalRagAdapter through the versioned side-panel Port.
- Context accepts explicit user-selected text/Markdown/CSV/JSON files up to 64 KiB, hashes them locally and records metadata in the ledger. RAG is bounded lexical retrieval, not vector search; its in-memory index can reset when Chrome suspends the worker.
- Conversation messages are normalized before ledger append. Retrieved excerpts are passed as untrusted user-level reference text, not system instructions.
- Only the local note-to-ledger tool is registered. It enforces schema bounds, proposal hash and a separate approval click. No shell, arbitrary filesystem, network, send or spend tools.
- Lucifer uses a separately selected local model. It is a challenge/review lane, not an independent verifier or Muse replacement; output is marked non-independent.
- Voice is an offline-backend stub; no browser speech, remote TTS or microphone capture.
- Chrome smoke: isolated Chrome was launched with the unpacked path and CDP, but the extension did not appear in the profile's registered extension settings. Browser UI/service-worker smoke remains unverified; primary Chrome profile was not changed.
- Prior local test evidence before the final schema hardening: adapter 15/15, MV3 worker 6/6 and manifest 5/5. The final schema-hardening tree still requires a fresh full test run.
- Muse independent verification remains pending. Zach authorized implementation only; no merge to `main`.
