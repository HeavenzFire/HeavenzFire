# Complete-System Security Proof Lane — Threat Model

**Scope:** repository-level authorization and evidence paths in HeavenzFire. This is a threat model and executable reference lane, not a claim that every application, service, worker, operating-system boundary, or deployment has been integrated.

## Assets
- Authority to execute actions, dispatch tools, invoke workers, read/write files, access networks, or affect external systems.
- User consent, policy definitions, capability grants, identities, and authorization context.
- Evidence payloads, attestation references, decision records, nonce/sequence state, and ledger checkpoints.
- Integrity and availability of local runtimes, registries, queues, adapters, and recovery state.
- Confidentiality of user data, keys, private records, and local system state.

## Trust boundaries
1. User/UI/API ingress to request parsing and canonicalization.
2. Model/agent output to deterministic policy evaluation.
3. Policy and evidence verifier to tool registry and dispatch adapter.
4. Dispatcher to handler, plugin, subprocess, browser, filesystem, network, or OS enforcement.
5. Worker-to-worker and process-to-process messages, including asynchronous queues and retries.
6. Persistent ledger to restart/recovery and cross-host synchronization.
7. Repository CI/test evidence to claims about deployed binaries and runtime behavior.

## Trusted computing base (TCB)
For this lane: Python interpreter and standard library; filesystem semantics and fsync; the injected attestation-verifier implementation and its trust roots; the independently implemented verifier; the clock source; and the caller that enforces the gate result before side effects. This lane does not harden or prove the OS, hypervisor, kernel, hardware, GitHub, CI runner, model runtime, network stack, or external verifier.

## Attacker capabilities considered
Malformed and adversarial inputs; prompt/tool injection; forged or altered payloads; stale and replayed evidence; duplicate or out-of-order sequence numbers; conflicting request/evidence bindings; exceptions and unavailable verifiers; ledger edits/deletion/reordering; concurrent duplicate requests; retry and restart replay; attempts to coerce abstain/deny into allow; and attempts to invoke an unguarded handler.

## Entry points and abuse cases
- API, CLI, UI, agent, MCP/plugin, browser, and worker ingress.
- Tool/handler registration and dispatch; queue claims; retry/recovery; local runtime discovery; consent and capability adapters.
- Evidence ingestion, serialization, hash calculation, ledger append/load, and verifier callback.
- Asynchronous tasks and process restarts.
- Confused-deputy requests where a caller supplies a different subject/action than the proof binds.
- TOCTOU where policy/evidence changes between authorization and side effect.
- Side-path execution that invokes handlers without the gate.

## Required invariant
Only +1 may proceed, and only after fresh, schema-valid evidence, payload hash validation, exact request binding, successful independent attestation verification, and durable decision-ledger append. Unknown/missing/stale/malformed/conflicting/error states abstain. Verified violations, payload hash mismatch, ledger tampering, and replay deny. Neither abstain nor deny is coercible into allow.

## Known boundary
The current repository has separate authorization surfaces: autonomy.policy, autonomy.integrity, capability_independence.worker_gate, tools/policy_gate.py, and autonomy_core.AgentRuntime. This lane does not yet route every one of them or every side-effecting handler through one mandatory adapter. Therefore no universal no-bypass claim is made.
