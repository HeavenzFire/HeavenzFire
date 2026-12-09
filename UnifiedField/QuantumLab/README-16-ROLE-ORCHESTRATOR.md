# Local 16-role orchestrator

This entry point runs the sixteen-role dependency DAG against a local OpenAI-compatible inference server. It is separate from the metadata-only task inbox and does not execute model-generated code.

## Requirements

- Node.js 18 or newer (built-in `fetch`; no npm dependencies).
- A local inference server exposing `POST /v1/chat/completions`.
- Default endpoint: `http://127.0.0.1:11800`.
- Default model: `heavenzfire-qwen-0.5b`.

## Run from PowerShell 5.1

```powershell
$root = Join-Path $env:USERPROFILE 'HeavenzFire\UnifiedField\QuantumLab'
node (Join-Path $root 'sixteen-role-orchestrator.cjs') 'Audit the local Unified Field runtime; report evidence, defects, and next tests.' --max-parallel=2 --max-tokens=256
```

Optional environment overrides are `HF_UNIFIED_FIELD_INFERENCE_URL`, `HF_UNIFIED_FIELD_MODEL`, `HF_UNIFIED_FIELD_MAX_PARALLEL`, and `HF_UNIFIED_FIELD_MAX_TOKENS`. Command-line options are `--endpoint=`, `--model=`, `--max-parallel=`, `--max-tokens=`, and `--timeout-ms=`.

## Per-role model routing and live progress

The runner can send different DAG roles to different model IDs through one OpenAI-compatible loopback endpoint. Unmapped roles use the fallback `HF_UNIFIED_FIELD_MODEL` (default `heavenzfire-qwen-0.5b`). Set `HF_UNIFIED_FIELD_ROLE_MODELS` to a JSON object keyed by the exact role IDs:

```powershell
$env:HF_UNIFIED_FIELD_INFERENCE_URL = 'http://127.0.0.1:11434'
$env:HF_UNIFIED_FIELD_ROLE_MODELS = @'
{
  "architect": "gemma3:1b",
  "planner": "gemma3:1b",
  "researcher": "gemma3:1b",
  "requirements": "qwen2.5:0.5b",
  "designer": "gemma3:1b",
  "builder": "qwen2.5:0.5b",
  "integrator": "gemma3:1b",
  "test-engineer": "qwen2.5:0.5b",
  "security-reviewer": "gemma3:1b",
  "adversarial-verifier": "qwen2.5:0.5b",
  "reliability-engineer": "gemma3:1b",
  "performance-analyst": "qwen2.5:0.5b",
  "documentation": "gemma3:1b",
  "evidence-auditor": "gemma3:1b",
  "release-manager": "qwen2.5:0.5b",
  "synthesis": "gemma3:1b"
}
'@
node (Join-Path $root 'sixteen-role-orchestrator.cjs') 'Audit the local Unified Field runtime; report evidence, defects, and next tests.' --max-parallel=1 --max-tokens=384 --timeout-ms=0
```

Use the Ollama endpoint only when its OpenAI-compatible API is actually listening at `127.0.0.1:11434`. The role map selects model IDs; it does not install models or prove they are loaded. The current Windows model-pool profile uses concurrency 1 and routes only to `gemma3:1b` and `qwen2.5:0.5b`; it sets `--timeout-ms=0` to disable inference request timeouts. A positive timeout may be supplied explicitly when desired.

The CLI now emits `[START]`, `[PASS]`, `[REVIEW]`, `[FAIL]`, and `[BLOCKED]` lines as roles change state, rather than remaining silent until the final report. The JSON report records the model selected for each role and the distinct models actually attempted. Sixteen roles remain logical DAG workers, not sixteen independent processes; outputs still require semantic review.

The endpoint guard accepts HTTP(S) loopback destinations only. The runner writes a timestamped report under `reports/runs` and updates `reports/latest-sixteen-role-run.json` beside the script. Keep generated reports local; they may contain task details.

## Gate semantics

- The DAG has sixteen distinct role IDs and only schedules a role after all prerequisites have usable, untruncated output.
- Empty output, refusal output, `finish_reason=length`, transport errors, and worker exceptions are not successes. Dependent roles are blocked.
- `qualityGate.passed` means all sixteen roles returned non-empty, non-refusal, untruncated output, met the deterministic role-specific lexical signal gate, and checkpoint observers did not fail. This is a structural/specificity screen, not semantic proof. It does **not** establish factual correctness.
- Overall report status remains `review_required` and `ok=false` until an independent semantic review is implemented and performed. Do not treat model prose as evidence that files were changed or tests passed.
- This runner makes inference HTTP requests in the Node process rather than spawning one Node child process per role, avoiding the separate child-process initialization failure seen in one Windows run. It cannot guarantee the local model server itself remains healthy.

## Quantum bridge API

The local orchestrator also exposes a bounded quantum execution adapter:

- `GET /api/quantum/health` — returns simulator availability and explicitly reports physical hardware readiness.
- `POST /api/quantum/execute` — accepts a declarative circuit and returns the selected provider's execution record.

Example request body:

```json
{
  "backend": "qiskit-aer",
  "shots": 4096,
  "seed": 144,
  "circuit": {
    "name": "bell-phi-plus",
    "qubits": 2,
    "operations": [
      { "gate": "h", "target": 0 },
      { "gate": "cx", "control": 0, "target": 1 }
    ]
  }
}
```

The endpoints are under `/api/` and therefore use the orchestrator's existing bearer-token authentication when enabled. Requests are limited to 12 qubits, 256 gates, 100,000 shots, and one active quantum job. The server launches a fixed Python runner with `spawn` (no shell), a 60-second timeout, a 16 KiB request limit, and bounded output. Only `statevector-simulator` and `qiskit-aer` are accepted; a requested backend is never silently substituted.

The Python executable is selected from `HF_QUANTUM_PYTHON`, then the local `quantum/.venv-conda-probe`, then `quantum/.venv`. The runner uses the shared provider registry and returns a SHA-256-attested execution artifact. Aer output is marked `hardware_execution=false`; no physical QPU is implied.

The Pantheon repository now contains a server-side Orchestrator-33 adapter for this service. It registers logical slot 13 for quantum execution and slot 21 for result verification. To supply the DPAPI-backed bearer token to the Pantheon Node process, dot-source `LocalOrchestrator/Set-HeavenzFireQuantumBridgeEnvironment.ps1` in the same PowerShell session before launching the server; never expose the token through browser/Vite variables.

The existing 16-role DAG remains a separate review/orchestration workflow; its roles are not reclassified as quantum agents. The adapter registers two logical slots, not 33 running workers.

## Tests

```powershell
node --test (Join-Path $root 'sixteen-role-orchestrator.test.cjs')
```
