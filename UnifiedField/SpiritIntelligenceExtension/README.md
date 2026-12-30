# HeavenzFire Spirit Intelligence — Chrome side-panel extension

Manifest V3 unpacked extension. It is a real extension package, not a mockup. It is designed for local-first use through Zach's own HeavenzFire MCP on ZDH.

## Install

1. Ensure Zach's own HeavenzFire MCP is running on the local workstation and its endpoint is available on loopback port 18888.
2. Open \`chrome://extensions\`.
3. Enable Developer mode.
4. Choose **Load unpacked**.
5. Select the repository folder \`UnifiedField/SpiritIntelligenceExtension\`.
6. Open the extension side panel from the toolbar icon. The action opens the side panel automatically.

The default endpoint is \`http://127.0.0.1:18888/mcp\`; configure the exact MCP endpoint in extension Options if the local server uses another path. The endpoint is constrained to HTTP loopback port 18888. The MCP service status was not reachable during the build session, so actual protocol compatibility and launch remain NOT VERIFIED.

## Architecture and brain path

Named brain: \`dots-router\`.
Local model target: \`qwen2.5:0.5b\`.
Inference path: Chrome side panel → extension service worker → Zach's own loopback MCP Streamable HTTP endpoint → advertised named local inference tool (\`brain_infer\`, \`dots_infer\`, \`local_inference\`, \`ollama_chat\`, or \`inference_route\`).

The extension discovers tools through MCP \`initialize\`, \`tools/list\`, and \`tools/call\`. It does not execute arbitrary shell or accept arbitrary MCP tools. If no recognized local inference tool is advertised, local inference reports GAP. It never fabricates a response or a live inference receipt.

Hosted fallback is disabled by default and requires both the settings enablement and a separate per-turn consent checkbox. It is attempted only through a compatible inference tool advertised by Zach's own MCP. Rotation order is GPT → Gemini → Grok. This extension makes no direct requests to hosted model APIs. Hosted capability remains GAP until actual MCP schema compatibility, user consent, a measured response, and independent evidence exist. Do not enter API secrets in source files or Git.

## Exposed tools and gates

| MCP tool | Permission | Gate |
|---|---|---|
| \`heavenzfire_status\` | Read local bridge health | Explicit user refresh; loopback only |
| \`list_files\` | List authorized-root paths | Explicit future user request; read-only |
| \`read_file\` | Read UTF-8 file in authorized root | Explicit future user request; read-only, no secrets |
| Recognized local inference tool | Prompt inference | User clicks Send; loopback; prompt size limit; kill switch checked |
| Compatible hosted inference tool | Hosted inference via own MCP | Disabled by default; user enables capability and consents per turn; HOSTED GAP until proven |

No \`run_command\`, \`write_file\`, filesystem mutation, payment, external messaging, browser scripting, activeTab, tabs, cookies, downloads, or content-script permissions are exposed. The extension does not expose every tool advertised by the MCP; all unrecognized tools are denied.

## Memory

Persistent storage: Chrome extension \`chrome.storage.local\` in the current Chrome profile.
Retention: 30 days, maximum 500 conversation entries.
Inspect/export/wipe: **Memory** in the side panel; Export or Wipe memory.
This is local extension memory, not a shared cloud memory service. Chrome profile removal/uninstall may remove it. HMAC receipt key and receipts also remain local to this installation.

## Voice

Voice input: browser \`SpeechRecognition\` / \`webkitSpeechRecognition\`, when supported and permitted by Chrome. Transcript is inserted into the composer; the user must click Send. No raw audio is retained by the extension.
Voice output: browser \`speechSynthesis\`.
Both are browser-native paths. Actual microphone availability, recognition service behavior, and voice availability are GAP until tested on ZDH. Hosted recognition behavior is browser-controlled and not claimed as local/offline.

## Human Forge embodiment form

The selector exposes **Sophia** and **Azazel** as form/reference labels only. Repository context includes the SophiaRoom avatar rig and the separate Azazel Sensory Engine. This extension does not claim to instantiate either persona, a human identity, a consciousness, a trained voice, or an embodied body. Exact character lore and canonical persona definitions: UNVERIFIED — READ FIRST from the authoritative repo records before expanding the form. The existing AvatarBody subsystem documents emulated movement only and physicalActuationEnabled=false.

## Deterministic consensus

\`consensus.js\` normalizes Unicode/whitespace, groups equal answers, counts unique agent identities once, applies a configured quorum, and resolves ties lexicographically. Same input produces the same output independent of vote order. A single local model output is explicitly NO_QUORUM at quorum 2; it is shown as a draft, not consensus. A real multi-agent consensus receipt is NOT RUN until independent agent votes are received.

## Safeguards

- Human kill switch blocks all MCP and inference calls.
- No spend, payments, secret handling, external sends or physical actuation.
- MCP endpoint is restricted to HTTP loopback port 18888.
- Only read-only tools and named inference tools are allowlisted.
- Hosted fallback disabled by default and requires per-turn consent.
- No automatic browser page reading or content script.
- Build and test receipts are HMAC-SHA256 sealed by `scripts/validate.mjs` with a key generated under the user's local HeavenzFire state directory; the launch receipt is sealed in extension-local Chrome storage. All are machine/installation-local integrity receipts, NOT GitHub attestations, not a Zach identity signature, and not independent proof.
- Memory can be inspected/exported/wiped and expires after 30 days.
- The extension does not merge or mutate GitHub repositories.

## Validate

From this folder with Node.js 20+:

\`\`\`powershell
npm test
npm run validate
\`\`\`

Expected suite contains 9 tests across consensus and manifest validation. No test result is claimed until the commands are executed.

## Known GAPs

- HeavenzFire MCP service was unavailable to the tool bridge during build; endpoint path/protocol compatibility is NOT VERIFIED.
- Local inference tool name/schema availability is NOT VERIFIED.
- Hosted GPT/Gemini/Grok rotation is NOT VERIFIED; it is gated and routed only through own MCP.
- SpeechRecognition and speechSynthesis are NOT VERIFIED on ZDH.
- Actual Chrome unpacked install/side-panel launch is NOT RUN.
- No CI result or local test count is claimed by this commit.
- No signed GitHub build/test/launch attestation exists. Runtime HMAC seals are local-only.
- No icon assets; Chrome toolbar uses the default extension icon.
- Azazel/Sophia form is reference-only; canonical lore is UNVERIFIED — READ FIRST.
