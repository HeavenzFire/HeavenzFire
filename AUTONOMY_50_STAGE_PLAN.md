# HeavenzFire autonomy: 50-stage execution plan

This is an execution ledger, not a claim that the stages are complete. Production autonomous dispatch remains disabled until the full acceptance path, isolation, persistence, independent review, and rollout gates pass. A local unit test is not evidence of a live sandbox or cloud launch.

## Status

- Repository baseline: main at ac797d7c5813fb01d89d55ba40533aee6f5d355e.
- PR #249 and PR #252: merged.
- PR #251: open draft with overlapping autonomy work; do not merge without reconciling implementation differences.
- Stage 1 is complete. Stages 2-5 have local implementation and exact-head CI success; reviewer sign-off and deployment-owned provider integration remain pending.
- Stage 35 (live Docker MicroSandbox acceptance on GitHub Actions) passed on workflow run 48361970934.
- Other stages remain pending.

## Stages

1. Baseline audit of main, merged PRs, active branches, and existing test evidence.
   - Status: COMPLETE: verified current main SHA, merged PR #249 and #252, and inspected open competing PRs.
2. Integrate ternary admission into Agent Hive dispatch before any role invocation.
   - Status: CI PASSED: admission is required before Hive invokes roles; reviewer sign-off pending.
3. Bind local and remote backend classes to fixed trusted risk classes; prohibit risk downgrades.
   - Status: CI PASSED: fixed backend-to-risk mapping and downgrade rejection; reviewer sign-off pending.
4. Enable only verified, allowlisted, budgeted local compute for autonomous dispatch.
   - Status: CI PASSED: verified bounded local compute can dispatch without per-run human approval; trusted-provider review pending.
5. Require trusted, exact action-and-run-scoped approval verification for remote inference.
   - Status: CI PASSED: remote inference requires exact run-scoped approval and a trusted verifier callback; production approval-provider integration pending.
6. Connect the bounded deterministic event queue to Hive task admission and scheduling.
   - Status: IMPLEMENTED LOCALLY: ready role envelopes are queued deterministically, capacity is reserved before enqueue, and claimed tasks are acknowledged only after completion; exact-head CI pending.
7. Replace in-memory-only queue state with a durable transactional queue.
   - Status: PENDING
8. Add worker leases with bounded lease duration and ownership fencing.
   - Status: PENDING
9. Add watchdog detection for stalled, abandoned, and expired tasks.
   - Status: PENDING
10. Add bounded retry policy with deterministic retry classification and backoff.
   - Status: PENDING
11. Add a dead-letter quarantine for exhausted or policy-rejected tasks.
   - Status: PENDING
12. Persist idempotency keys and replay-safe task/result digests across restarts.
   - Status: PENDING
13. Add task cancellation and cooperative shutdown propagation.
   - Status: PENDING
14. Propagate the kill switch through admission, queue claim, and worker execution.
   - Status: PENDING
15. Define and enforce explicit task state transitions with invalid-transition tests.
   - Status: PENDING
16. Add an aggregate per-run resource ledger that reserves and decrements budgets.
   - Status: PENDING
17. Calibrate energy/runtime estimates against measured local execution data.
   - Status: PENDING
18. Integrate deterministic energy-aware backend selection into actual Hive planning.
   - Status: PENDING
19. Add capacity-aware scheduling with bounded queues and no work loss on saturation.
   - Status: PENDING
20. Validate DAG shape, missing dependencies, duplicate role IDs, and cycles before dispatch.
   - Status: PENDING
21. Add fairness and starvation bounds without sacrificing deterministic ordering.
   - Status: PENDING
22. Persist task envelopes with canonical payload digests and schema versions.
   - Status: PENDING
23. Add strict task input schemas, payload-size limits, and canonical serialization.
   - Status: PENDING
24. Version autonomy policy and bind each run to an immutable policy digest.
   - Status: PENDING
25. Attach provenance and verification state to every evidence reference.
   - Status: PENDING
26. Define a signed approval envelope with expiry, nonce, action, task, and policy binding.
   - Status: PENDING
27. Connect the trusted approval verifier to the actual approval provider and test revocation.
   - Status: PENDING
28. Route eligible local tasks only through fixed MicroSandbox command profiles.
   - Status: PENDING
29. Enforce network-deny policy at the sandbox boundary and verify it in live acceptance.
   - Status: PENDING
30. Enforce read-only workspace and explicit per-task filesystem allowlists.
   - Status: PENDING
31. Redact credentials and sensitive task content before staging, logs, and artifacts.
   - Status: PENDING
32. Pin sandbox images by digest and verify image provenance before execution.
   - Status: PENDING
33. Enforce CPU, memory, PID, disk, output, and wall-clock limits at the OS boundary.
   - Status: PENDING
34. Add platform-specific isolation review for Windows, Linux containers, and cloud runners.
   - Status: PENDING
35. Run live Docker MicroSandbox acceptance on supported CI runners.
   - Status: COMPLETE for the current GitHub Actions live-container acceptance; multi-platform acceptance remains pending.
36. Create append-only, tamper-evident, privacy-minimized audit records.
   - Status: PENDING
37. Add audit retention, bounded memory, rotation, and recovery policies.
   - Status: PENDING
38. Add structured metrics for queue depth, latency, retries, worker health, and denials.
   - Status: PENDING
39. Instrument energy consumption and report measured Wh/task with uncertainty.
   - Status: PENDING
40. Add deterministic replay from persisted envelopes, policy versions, and evidence digests.
   - Status: PENDING
41. Add chaos tests for worker crashes, queue restart, disk failure, and network loss.
   - Status: PENDING
42. Add adversarial prompt, malicious payload, and privilege-boundary regression tests.
   - Status: PENDING
43. Add property-based and fuzz testing for ternary policy, schemas, and queue transitions.
   - Status: PENDING
44. Add full cross-platform integration tests and exact-head CI evidence.
   - Status: PENDING
45. Add cloud secret and environment preflight without exposing secret values.
   - Status: PENDING
46. Add narrow Tailscale ACL and endpoint health preflight for cloud execution.
   - Status: PENDING
47. Run a bounded 72-worker scale experiment only after capacity and isolation gates pass.
   - Status: PENDING
48. Obtain independent security review of threat model, isolation, approvals, and recovery.
   - Status: PENDING
49. Run a staged canary with explicit operator authorization, rollback, and stop conditions.
   - Status: PENDING

## Non-negotiable release gates

- Unknown safety, evidence, isolation, health, approval, or budget state must abstain or deny.
- Irreversible actions and arbitrary shell/network/filesystem capabilities are not part of autonomous dispatch.
- Remote inference is an external effect and requires trusted task-scoped approval.
- Model output remains untrusted until independently verified.
- No 72-worker or cloud launch is implied by this plan.
- Production enablement requires a separate explicit authorization after all 50 stages and acceptance evidence are complete.
