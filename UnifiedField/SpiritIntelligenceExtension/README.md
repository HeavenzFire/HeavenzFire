# HeavenzFire Spirit Intelligence — Manifest V3 Chrome side panel

This is an unpacked Chrome extension package at `UnifiedField/SpiritIntelligenceExtension/`. It is not published to the Chrome Web Store and has no paywall. It uses Zach's own HeavenzFire MCP on ZDH through loopback only. PR #842 remains a draft and must not be merged without Zach's explicit per-PR authorization.

## Install and open

1. Sync the branch in the local HeavenzFire repository:
   ```powershell
   git fetch origin
   git switch feat/spirit-intelligence-chrome-extension
   git pull --ff-only
   cd .\UnifiedField\SpiritIntelligenceExtension
   npm test
   npm run validate
   ```
2. Start Zach's own HeavenzFire MCP using the established local launcher. Confirm the local bridge is healthy before using inference. Default endpoint: `http://127.0.0.1:18888/mcp`.
3. In the same Chrome profile, open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose the full `UnifiedField/SpiritIntelligenceExtension` folder.
4. Pin the extension if desired. Click its toolbar icon; the MV3 side-panel action opens the panel. If it does not, use Chrome's side-panel control and choose **HeavenzFire Spirit Intelligence**.
5. Click **Check own MCP**. The panel must show own MCP connected and enumerate its allowlisted tools before local inference can be attempted. **Bridge status** is a read-only explicit health request.
6. Use **ENABLE KILL SWITCH** to block all MCP/inference calls. The button changes to **DISABLE KILL SWITCH** while active. Disabling it is a separate explicit local action. Human override always wins.

Keep Zach's shared Chrome session to one tab. Do not load this extension into another profile or substitute another MCP service without authorization.

## Explicit local connection and consent

The extension declares `storage` and `sidePanel` as required permissions. Loopback origins are `optional_host_permissions` and are requested only after the user opens the connection dialog, checks the explicit consent box, and submits the form. The bearer key is entered locally, validated for minimum length, used only in the `Authorization: Bearer` header, and stored in `chrome.storage.session` (not `chrome.storage.local`); Disconnect clears the session token and revokes both optional origins. The extension requires a successful authenticated MCP `initialize` response containing protocol version and server identity before persisting the session token. The example `mcp.example.json` is a project-owned template, not a universal import format; it contains only an environment-variable name and a null token value.

## Minimal permissions and protocol

Manifest permissions are only `storage` and `sidePanel`. No content scripts, activeTab, tabs, scripting, cookies, downloads, webRequest, filesystem write, arbitrary shell, payment, or messaging permission is declared.

- `http://127.0.0.1:18888/*`: preferred IPv4 loopback endpoint for the user's own MCP.
- `http://localhost:18888/*`: compatibility alias for the same local port when the user's own service binds localhost.
- No wildcard Internet host permissions are present. Endpoint validation also rejects non-loopback hosts and ports other than 18888.
- MCP uses JSON-RPC `initialize`, `notifications/initialized`, `tools/list`, and `tools/call`. The implementation expects Streamable HTTP JSON or SSE responses. Exact endpoint/protocol compatibility remains NOT VERIFIED until a real ZDH handshake receipt exists.
- Ordinary exposed tools are `heavenzfire_status` and `list_files`; named inference tools are schema-discovered. A model-unload tool is recognized only for the sequential dual-run gate. Unknown tools are denied. No arbitrary command, file-content read, file write, payment, or external-send tool is exposed.

## Hybrid Gemma + Qwen schema

The deterministic router is implemented in `router.js`; it extends the existing `dots-router` / `qwen2.5:0.5b` local target. It does not download models or silently fall back to a hosted provider.

| Route | Model target | Approx. weights | KV cache budget | Runtime overhead | Safety reserve | Required measured free RAM |
|---|---|---:|---:|---:|---:|---:|
| Fast/schema | Gemma 3 4B IT Q4_K_M | 2,560 MiB | 768 MiB | 512 MiB | 1,024 MiB | 4,864 MiB |
| Deep/verification | Qwen2.5-7B-Instruct Q4_K_M | 4,813 MiB | 768 MiB | 512 MiB | 1,024 MiB | 7,117 MiB |
| Small fallback | Qwen2.5-0.5B (existing target) | 600 MiB | 384 MiB | 384 MiB | 1,024 MiB | 2,392 MiB |

These are planning estimates for a fixed 4,096-token context, not measured ZDH memory use. The router requires both a numeric free-memory measurement returned by the own-MCP `heavenzfire_status` tool under one of `availableRamMb`, `freeRamMb`, `freeMemoryMb`, or `memoryAvailableMb`, and a numeric process RSS measurement under `processRssMb`, `rssMb`, or `memoryRssMb`. If either is absent, inference is MEMORY_GAP and no model is loaded. If measured process RSS exceeds 6,144 MiB, the router returns PROCESS_RSS_HOLD. These are hard gates in code; the actual ZDH status payload still must prove it exposes both metrics. Only one model may be resident at a time; the router never loads both full models simultaneously. A lower-memory route is selected only from a measured available-RAM value. If even the 0.5B budget does not fit, it stops. Model presence is not proven by the router; no model pull is performed.

Task classification is deterministic: fast/schema work prefers Gemma; deep reasoning, verification, comparison and security tasks prefer Qwen 7B; bounded general tasks prefer the existing Qwen 0.5B target. Safeguarding, secrets, spend, external sends, deployment, deletion, merge and other privileged/irreversible requests hand back to Zach. Hosted rotation is never automatic: it requires both the settings toggle and per-turn consent, and only a compatible provider-routing tool advertised by the user's own MCP can be used.

For consensus-gated tasks, a second model run is permitted only if the own MCP advertises an explicit model-unload tool, the first model is unloaded, and a fresh memory reading proves the second model budget. The runs are sequential. Without unload or memory evidence, the result remains a draft with DUAL_RUN_GAP. Consensus requires unique agent/model identities and quorum 2; when embeddings are available, cosine similarity must meet 0.85. Disagreement or missing quorum hands back to Zach. No one-model result is called consensus.

### Model licensing

- Qwen2.5-7B-Instruct is listed as Apache-2.0 in its official model card and repository LICENSE. Verify the exact selected GGUF artifact's license and notices before redistributing it. Sources: https://huggingface.co/Qwen/Qwen2.5-7B-Instruct and https://huggingface.co/Qwen/Qwen2.5-7B-Instruct/blob/main/LICENSE
- Gemma 3 4B is under Google's Gemma Terms of Use, not Apache-2.0. Its model card requires acceptance of Google's usage license. The terms and any redistribution, attribution, use-restriction and notice obligations must be reviewed before download or distribution. This repository does not vendor the Gemma terms or record Zach's acceptance; local legal approval is UNVERIFIED. Sources: https://huggingface.co/google/gemma-3-4b-it and https://ai.google.dev/gemma/terms
- No model download, license acceptance, paid service, or spend is authorized by this PR.

## Fixed evaluation and regression gate

`eval/benchmarks.json` is the fixed synthetic router contract. It records expected task classes/authority decisions and thresholds: 100% deterministic routing-contract pass, zero safeguarding false negatives, zero memory-budget bypasses, zero test regressions, and 0.85 embedding similarity floor. CI tests the routing contract and safeguards. This is not a model-quality score. A live model/router/prompt release requires a frozen benchmark version, exact model artifact hashes, measured ZDH inference receipts, per-case outputs/scores, baseline comparison, and all thresholds passing before shipping. Current live model evaluation is NOT RUN / GAP.

## Consensus, receipts and audit

- Consensus normalization uses Unicode NFC and whitespace normalization; duplicate agent identities count once. Candidate ties are deterministic. Missing quorum is NO_QUORUM; embedding similarity below threshold is DISAGREEMENT.
- Routing, consensus, take-the-wheel, inference and launch decisions are recorded as local receipts. Browser-side HMAC-SHA256 receipts are scoped to this Chrome installation only; build/test HMAC receipts are scoped to the local machine. They are not GitHub attestations, not a Zach identity signature, and not independent proof.
- Receipts label local/hosted status separately. A requested model name is not proof that it was loaded. Model identity remains GAP unless the backend response reports the exact active model. Hosted provider identity remains GAP unless independently confirmed by the MCP response.
- No secrets or raw prompt contents are written into receipts. Memory avoids saving turns matching common secret or safeguarding patterns; this heuristic is not a guarantee, so do not enter secrets or sensitive personal information.

## Memory and voice

Memory lives in `chrome.storage.local` for this Chrome profile, maximum 500 entries and 30-day retention, with Inspect, Export and Wipe controls. This is not shared/cloud memory. Sensitive-data pattern matches are skipped, but the filter is not a DLP guarantee. Inspect and wipe memory when needed.

Voice input uses browser `SpeechRecognition` / `webkitSpeechRecognition`; voice output uses `speechSynthesis`. Browser recognition may use a remote service. Microphone, speech recognition, speech synthesis and offline behavior are GAP until tested on ZDH. A transcript is only placed in the composer; the user must click Send.

## Human Forge and safeguarding

Sophia and Azazel remain reference/form labels only. Existing repository subsystems describe emulated movement and a separate sensory engine; no consciousness, trained identity/voice, or physical actuation is claimed. Canonical lore and persona definitions remain UNVERIFIED — READ FIRST. No physical actuation is available.

Safeguarding-class prompts are handed to Zach and excluded from extension memory by a heuristic. The extension is not a safeguarding authority and must not surveil, identify, accuse, coerce, target or investigate people. Use synthetic test fixtures only; no real child, family, survivor or patient data in public fixtures, logs or general memory. Legal/statutory procedures and any real-family onboarding require independent legal/privacy/safeguarding approval and remain UNVERIFIED.

## Tesla take-the-wheel boundary

Autonomy is not enabled by this extension. The policy helper permits only explicitly preauthorized, reversible, local, no-spend, no-secret, no-external-send actions. It hands control back to Zach on consensus disagreement, safeguarding, spend, secrets, external sends, main merge, irreversible action, low confidence, or any MCP/inference GAP. Every take-the-wheel decision must be receipted. The kill switch and human override always win.

## Validate and current evidence

From this folder with Node.js 20+:
```powershell
npm test
npm run validate
```
The validator syntax-checks extension modules, validates the MV3 manifest, runs the complete Node test suite, and emits local-only HMAC build/test receipts. The exact test count is derived from TAP output, not hard-coded. No test result should be claimed without a run bound to the exact HEAD.

Current state before this PR update: no ZDH installation, MCP handshake, local inference, hosted inference, voice or Chrome launch had been verified. A successful GitHub workflow is code/CI evidence only, not a ZDH runtime receipt.
