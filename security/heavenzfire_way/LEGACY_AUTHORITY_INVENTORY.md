# Legacy authorization and execution-path inventory

Repository snapshot inspected: branch base commit de2e19315ad051e54e4e776e234f243617775cc4. This is a bounded source inventory, not a complete call-graph proof.

| Path | Observed decision / execution surface | Current status against universal gate |
|---|---|---|
| autonomy/policy.py — evaluate | Independent APPROVE / DEFER / REJECT evaluator | Not wired to cryptographic proof gate; caller enforcement required |
| autonomy/integrity.py — evaluate_integrity | Composes capability policy and tri-state integrity evidence | Separate decision function; not universal |
| capability_independence/worker_gate.py — evaluate_dispatch | Policy + capability grant check | Separate decision function |
| capability_independence/registry.py — ToolRegistry.authorize | Returns boolean | Boolean authorization side path remains |
| tools/policy_gate.py — authorize | Returns {"allowed": bool}; CLI exits based on it | Boolean consent path remains; not adapted to central proof gate |
| autonomy_core/core.py — ActionPolicy.permits / AgentRuntime.submit / run_one | Boolean admission and registered handler execution | Direct execution path not wired to central proof gate |
| UnifiedField/FieldCore/autonomy-core.cjs — evaluateAutonomyAdmission | Returns ternary result but also derives autonomousDispatch boolean | Separate JavaScript policy core; not wired to Python proof gate |
| UnifiedField/BrowserBridge/chrome-automation-worker.cjs | Reads approved browser tasks and invokes bounded browser task runner | Distinct worker execution path; approval metadata is not cryptographically bound to central gate |
| video-enhancer/extension/background.js | User-clicked active-tab content-script injection | Separate extension; no central proof-gate integration demonstrated |
| security/complete_system_proof/gate.py | Reference evidence gate | Implemented reference only; not universal enforcement |
| security/heavenzfire_way/coordinator.py | Calls reference gate and enqueues exact ALLOW | New reference path only; existing paths above are not routed through it |

## New branch work

A `GatedExecutor` reference adapter now requires exact ALLOW, a hash-bound one-time outbox claim, and an `AtomicEffectAdapter.apply_once` contract. Tests cover the no-ALLOW/no-call rule and evidence/decision binding. No production adapter implements atomic side effects yet; this is not a migration of the legacy paths listed above.

## Required migration sequence
1. Replace boolean authorization return types with a shared DecisionRecord contract; never map truthiness to ALLOW.
2. Require proof-gate invocation in every handler/dispatch boundary, not merely at UI admission.
3. Remove or make non-authoritative legacy boolean helpers.
4. Bind exact evidence digest, subject, action, target, and idempotency key to a durable outbox command.
5. Add negative tests that call each legacy entry point directly and prove no side effect occurs without gate proof.
6. Repeat inventory using full repository-wide static call-graph analysis and runtime instrumentation.

## Inventory limitation
The repository tree was enumerated and named entry points were inspected. Search results and source inspection do not establish that every dynamic import, plugin, subprocess, browser path, native module, or indirect callback has been found. Universal gate enforcement remains OPEN.
