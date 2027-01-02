# HeavenzFire Unified Inference Fabric

## Authority and routing

The canonical inference API is loopback-only:

- **Fabric:** `http://127.0.0.1:11820/v1`
- **Compatibility facade:** `http://127.0.0.1:11800/v1` — forwards OpenAI-compatible requests to the fabric.
- **Ollama backend:** `http://127.0.0.1:11434`
- **llama.cpp backend:** `http://127.0.0.1:11801`

Only the fabric is authoritative for model discovery and inference routing. Ports 11434 and 11801 are provider backends, not agent-facing entrypoints. Port 11800 is retained so older clients continue working while still reaching the same fabric.

The fabric currently reports **two ready providers** and **11 model-registry entries**. The registry count is discovery, not proof that every installed model has passed a generation test.

## Connected components

- **Local worker fleet:** ports 18111, 18112, 18114, 18115, and 18116. All five are healthy and use `http://127.0.0.1:11820`.
- **TeamBridge:** its dispatcher uses the fabric directly and keeps its loopback/model allowlists.
- **PeerLink:** the Windows bridge and agent use the fabric directly; the hub is on 18990 and the 16-role orchestrator is on 18797.
- **MomentumQ Studio:** starts the llama.cpp backend, starts/verifies the fabric, and configures the 11800 compatibility facade to forward to 11820.
- **Unified Field dashboard:** port 8800; reports the fabric, compatibility facade, PeerLink hub, orchestrator, and the five active worker endpoints.
- **Legacy clients:** components still configured for port 11800 are transparently routed through the fabric.

## Model routes verified

- `heavenzfire-unified` → Ollama `qwen2.5:0.5b`
- `heavenzfire-fast` → llama.cpp `heavenzfire-qwen-0.5b`
- Ollama smoke-tested models: `qwen2.5:0.5b`, `heavenzfire-runtime:latest`, and `heavenzfire:latest`
- `gemma3:1b` also completed a direct fabric inference check.

Other models appear in the inventory but have not all been individually load-tested. In particular, do not assume larger models fit the laptop's available memory just because Ollama lists them.

## Routing and safety policy

- Loopback-only listeners.
- Explicit model/provider selection; no silent model substitution.
- FIFO-serialized provider inference to limit memory pressure.
- Ollama uses bounded context and releases models after requests.
- Provider errors remain visible; there is no automatic cross-provider failover.
- Model output is untrusted. It is not executed automatically.
- PeerLink orchestration is configured for one active role request at a time because one inference peer services the queue.

## Start and verify

Start the Studio and inference stack:

```powershell
.\Start-HeavenzFireStudio.ps1 -NoBrowser
```

Start the full Unified Field and run its acceptance checks:

```powershell
.\Start-UnifiedField.ps1 -NoBrowser
```

Run the four-route local model swarm smoke test:

```powershell
.\Start-UnifiedFieldSwarm.ps1
```

Verify live providers, aliases, workers, gateway, and PeerLink:

```powershell
python .\Verify-Fabric-Integrations.py
```

The full Unified Field acceptance check passed. The dashboard's build-model API reports the fabric as authoritative, both providers ready, and the 11800 compatibility facade upstream set to 11820.

## Latest validation

- Fabric health: 2/2 providers ready; 11 model-registry entries.
- Local worker fleet: 5/5 health checks pass; a real worker task returned HTTP 200.
- Model swarm: 4/4 selected model routes passed, including Ollama and llama.cpp.
- TeamBridge: 11/11 tests passed; live queue-to-inference smoke returned `E2E_OK`.
- PeerLink/orchestrator: 34/34 tests passed; a live 16-role run completed 16/16 roles with zero failed roles.
- Additional local orchestrator suite: 37/37 tests passed.
- Python worker runtime: 3/3 tests passed.
- PowerShell syntax validation: 7/7 scripts parsed successfully.
- Gateway compatibility: an OpenAI JSON-mode request through port 11800 reached the fabric and returned valid JSON.
- Unified Field startup: `UNIFIED_FIELD_ACCEPTANCE=PASS`.

## Local diffusion provider mesh

The InferenceFabric now has an additive loopback adapter for the dedicated [HeavenzFire Swarm Engine](https://github.com/HeavenzFire/HeavenzFire-Swarm-Engine/tree/feat/diffusion-mesh-20270102). The engine branch contains the Python diffusion mesh and a stdlib HTTP service bound only to 127.0.0.1:11830. The fabric adapter is UnifiedField/InferenceFabric/diffusion-provider.cjs. The 11800 compatibility gateway forwards the same image/video routes to the 11820 fabric.

- GET /api/diffusion/models exposes the engine's provider capability list.
- GET /health reports diffusion readiness separately from the two text providers.
- POST /v1/images/generations and POST /v1/videos/generations forward to the local mesh.
- Requests are plan-only by default. A request must set execute=true to invoke an installed local engine.
- Model/component paths are relative to the engine's configured model root; outputs are confined to its configured output root.
- No hosted fallback, automatic weight download, or non-loopback endpoint is permitted by the adapter.

The first callable adapters target stable-diffusion.cpp and gguf-org/diffusion. The Rust diffusion-rs entry is a library reference to stable-diffusion.cpp, not an independent engine. MNN, ONNX Runtime/ADI, OpenVINO, TensorRT, MLX and stable-diffusion.rs remain deferred until their APIs and licenses are independently audited.

This is code-level integration, not a claim of a running diffusion daemon, installed binaries, generated images, hardware coverage, or zero egress. A hard zero-egress guarantee still requires OS-level firewall/sandbox enforcement. See DIFFUSION-MESH-INTEGRATION.md for configuration and test boundaries.

## Known limits

- The 16-role run is **16 role tasks handled sequentially by one PeerLink inference worker**, not 16 independent model processes.
- The local worker registry currently reports 7 registered workers and 0 independently qualified workers. Health and smoke tests do not qualify a worker for trusted production work.
- Eight legacy/optional services remain offline in the dashboard inventory; the core inference, PeerLink, TeamBridge, Studio, and dashboard paths are healthy.
- The research interface on port 8765 is protected by an external/system listener (PID 4 returns HTTP 401). Startup leaves that listener untouched and treats research as optional.
- No cloud inference provider was configured and verified in this integration. The verified backends are local Ollama and llama.cpp.

## Hybrid local–online bridge policy prototype

The additive policy prototype is documented in [HYBRID-BRIDGE-POLICY.md](./HYBRID-BRIDGE-POLICY.md). It keeps local providers loopback-only and requires an exact, unexpired consent grant plus an HTTPS hostname allowlist before an online adapter can be invoked.

Run its policy tests with:

```powershell
node --test .\\UnifiedField\\InferenceFabric\\hybrid-bridge-policy.test.cjs
```

This policy module is not yet wired into the live inference gateway. It is not a firewall or sandbox; adapter review, secure consent storage, OS-level egress controls, and live traffic tests remain required before production use.

The adapter contract and tests are in hybrid-provider-adapters.cjs and hybrid-provider-adapters.test.cjs. Run both policy and adapter suites with:

    node --test .\\UnifiedField\\InferenceFabric\\hybrid-bridge-policy.test.cjs .\\UnifiedField\\InferenceFabric\\hybrid-provider-adapters.test.cjs

A loopback-only OpenAI-compatible adapter is also available for the local Digital Brain gateway at a configured local base endpoint (for example, http://127.0.0.1:11800/v1). It sends no credential header and refuses non-loopback hosts. Its tests use a mock transport and do not imply that the live local model server is currently running.
