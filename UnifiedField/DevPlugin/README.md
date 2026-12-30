# HeavenzFire Dev

Private, local-first developer MCP plugin. It is intentionally separate from the existing HeavenzFire Local / Agent OS apps and does not replace their app bindings.

## Tools

- `hf_dev_launcher_status`: current health and PID observations for MCP `18888`, LocalOrchestrator `18797`, and PeerLink `18990`. It reports reboot survival as `NOT_VERIFIED` unless the runtime exposes persisted proof.
- `hf_dev_ram_gate`: measures free RAM and this process's RSS, then checks the exact Qwen model in Ollama's installed-model inventory. It never downloads, loads, unloads, or kills models/processes.
- `hf_dev_brain_infer`: performs one real Ollama `/api/chat` call only after RAM and installed-model gates pass. A failure records `failClosed=1`; a successful call records `inference=1`.
- `hf_dev_receipts`: verifies the local SHA-256 chained JSONL ledger and aggregates `logical`, `concurrent`, `inference`, and `failClosed` with run/shard/worker/error fields. Prompts and responses are never written to receipts.
- `hf_dev_swarm_launch`: admission-only until a real dispatch adapter and job-scoped `GITHUB_TOKEN` identity are independently available. It deliberately returns `launched=false` and records the planned cohort as fail-closed; it does not fabricate per-worker execution receipts.

## Local install

Requires Node.js 18+. Install the package into a local MCP-capable host using its local-plugin import flow. The portable `mcp.json` starts `server.cjs` over stdio. This is a local process: saving the package to a ChatGPT account does not itself deploy the server to a workstation or make local services available to web/mobile clients.

Set `HF_DEV_QWEN_MODEL` only to an already-installed Ollama model (default `qwen2.5:0.5b`). Optional `HF_DEV_RECEIPT_PATH` selects the local receipt ledger. No token or secret is required by this plugin. It does not inspect token values.

Local service endpoints are fixed to loopback: MCP `127.0.0.1:18888`, orchestrator `127.0.0.1:18797`, PeerLink `127.0.0.1:18990`, Ollama `127.0.0.1:11434`. No telemetry or hosted fallback is implemented.

## Safety boundaries

- No shell, arbitrary command, GitHub mutation, public send, spend, merge, delete, or secret-management tool is exposed.
- Swarm dispatch remains blocked until the existing Dots/GitHub evidence path is wired to a verified job-scoped workflow identity and an independent approval gate.
- Blender and Talk are never enumerated for termination and no process termination API is called.
- A healthy HTTP endpoint is not proof of reboot persistence; a current PID is not proof of worker execution.

## Tests

Run `npm test` from this directory. Tests are deterministic and do not require a running local service or a model download.
