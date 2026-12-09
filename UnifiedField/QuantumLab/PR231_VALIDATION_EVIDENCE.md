# PR #231 — Windows Validation Evidence

**Branch:** `fix/pr-229-review-hardening`  
**Base:** `feat/quantum-nodlink-vortex-orchestrator`  
**Validation environment:** Windows x64, Node.js 24.22.1, Python 3.13.13, 12 logical CPUs  
**Validation checkout:** isolated temporary clone; the user's existing working tree was not modified.

## Automated regression validation

| Suite | Passed | Failed |
|---|---:|---:|
| Local orchestrator | 47 | 0 |
| DPAPI approval verifier | 5 | 0 |
| Sixteen-role orchestrator | 65 | 0 |
| Nodlink network | 8 | 0 |
| Quantum orchestrator bridge (Node.js) | 6 | 0 |
| Shared task registry (Python) | 9 | 0 |
| Quantum simulator (Python) | 24 | 0 |
| **Total** | **164** | **0** |

Changed JavaScript files also passed `node --check`. These are local Windows results; GitHub Actions results were still queued when this report was written.

## Sixteen-role local inference attempts

All attempts used the read-only PR review task, one role at a time, with checkpoint persistence enabled. A role being started is not counted as completed work.

| Model | Duration | Completed | Review required | Failed | Blocked | Checkpoint integrity |
|---|---:|---:|---:|---:|---:|---|
| `heavenzfire-qwen-0.5b` | 17.444 s | 0 | 1 | 0 | 15 | Valid |
| `qwen3:0.6b` | 5.997 s | 0 | 1 | 0 | 15 | Valid |
| `gemma3:1b` | 50.084 s | 0 | 0 | 1 | 15 | Valid |

Run IDs and checkpoint SHA-256 values:

- Qwen 0.5B: `4dbdb938-2c2b-4938-a2f7-a9df74db8954` — `50c70c1097087feb96c0943785de118983f9e57eb7886575a8f8d3f32db5fc21`
- Qwen3 0.6B: `c86e3b3a-eb77-459e-8173-e229658e9478` — `78150703823e60ade93387fed89e51f1418e26a3b525b5af474d93e43d65c2b0`
- Gemma3 1B: `e2e66eb7-002d-48f9-b839-40966f8db09c` — `6f5794f9ad8e4077d4a3d3bcf5312e8d2d7c72c31ff4f0c671b4e9e44e7fa609`

The Qwen 0.5B attempt returned placeholder fields. Qwen3 0.6B returned non-contract labels and marked supplied facts unknown. Both were correctly rejected by role-specific validation, and all dependent roles were blocked. The Gemma3 1B request failed with a model-runner error reporting Windows status `0xc0000409` and a CUDA PTX JIT compilation failure. The main gateway and inference HTTP health endpoints subsequently returned HTTP 200; no service restart was performed.

A separate Qwen3 0.6B formatting smoke test returned the four requested structured fields in 9.70 seconds. That smoke test does not establish full 16-role capability.

**Interpretation:** orchestration, fail-closed dependency blocking, and checkpoint accounting behaved as designed. None of these three model attempts passed the full 16-role quality gate. This is not evidence of a completed or successful agent swarm.

## Quantum simulator experiment

A Bell-state circuit was executed on the **software simulator**, not a physical QPU.

| Parameter | Result |
|---|---:|
| Shots | 1,024 |
| Seed | 369 |
| `00` counts | 493 |
| `11` counts | 531 |
| `00` probability | 0.4814453125 |
| `11` probability | 0.5185546875 |
| Shannon entropy | 0.9990064000866055 bits |
| State normalization | 0.9999999999999998 |
| Verification | Passed |

- Circuit SHA-256: `4e1913138ca11c9ba2dc9450d520d0fb1e5462419803d1ed6ab3bb192fdc9ac2`
- Experiment ID: `4b4fdd1faf40bff6065b0fd7`
- Artifact SHA-256: `b6227f9fe7a1e65d408ca23317581daf84397556bf85cf1f2c67544e89350ea4`
- Artifact size: 2,701 bytes

The artifact was independently re-hashed after writing; the SHA-256 matched the experiment attestation.

## Release status

**HOLD — not ready to merge or claim full-system superiority.**

1. Local regression suites pass: 164/164.
2. Quantum simulator experiment verifies successfully.
3. Checkpoint journals are valid for all three swarm attempts.
4. The 16-role quality gate has not passed with the available small local models.
5. GitHub Actions and independent semantic review remain outstanding.
6. No end-to-end throughput, energy-efficiency, or commercial-platform superiority claim is established by these runs.

Next gate: obtain completed CI results, then repeat the 16-role run with a model/backend that can satisfy the strict structured-output contract without weakening validation. Only after that should the full-system A/B benchmark be treated as accepted evidence.
