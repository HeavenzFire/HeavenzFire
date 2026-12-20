# Unified Field — online Swarm16 wiring and evidence boundary

Attribution: Zachary Dakota Hulse, a.k.a. HeavenzFire.

## Scope
This records the static Swarm16 addition under \`UnifiedField/AgentHive/online/\` and distinguishes repository-observed artifacts from the separate local registry report supplied in the 2026-12-20 handoff. The online unit is a standalone browser/Node deterministic state machine. It is not connected to the PeerLink cloud runner, local services, or local Unified Field runtime.

## Existing repository artifacts inspected on main
Fetched from \`HeavenzFire/HeavenzFire\` at main commit \`1dbfae0e41ddf90612453cd6509edf10a7f69abc\` before branch creation:
- \`UnifiedField/AgentHive/README.md\`
- \`UnifiedField/AgentHive/CLOUD-AGENT-HIVE-SETUP.md\`
- \`UnifiedField/AgentHive/hive.cjs\`
- \`UnifiedField/QuantumLab/sixteen-role-orchestrator.cjs\`
- \`unified-field/CLOUD-BUILD.md\`

The canonical role source exports 16 roles with IDs, titles, tasks, and a dependency DAG. This unit reuses those exact definitions. Existing \`hive.cjs\` is a separate CommonJS runner with a deterministic fleet planner, explicit approval and per-task admission, and unverified model output. The cloud setup describes a PeerLink/Tailscale path requiring secrets and operator configuration; this static unit does not call it. The lower-case cloud build document describes the committed registry; it does not establish that the separate local 30-component registry is present in GitHub.

## Online component relationship
These are architectural touchpoints, not runtime imports or completed registry wiring.

| Component ID | Relationship | Evidence status |
|---|---|---|
| \`swarm\` | Directly represented by deterministic 16-role state machine and UI. | Implemented in this branch; test result reported separately. |
| \`thousand-agent-orchestrator\` | Adjacent concept; this artifact is capped at 16 logical roles and does not claim a thousand-worker runtime. | No connection implemented. |
| \`ledger\` | Owns a local, exportable SHA-256 hash-chained run ledger. | Implemented; not shared or distributed. |
| \`consensus\` | Could later review exported evidence through an independent boundary. | No integration implemented. |
| \`adversary\` | Could later challenge exported evidence and supply negative tests. | No integration implemented. |
| \`verifier\` | Distinct attestor field required before a role can become completed. | State-machine check only; identity not authenticated. |
| \`integration\` | Documents boundary and missing adapter work. | Documentation only; no runtime wiring. |
| \`docs\` | This document and online README explain scope and limitations. | Documentation committed. |
| \`security\` | Static artifact has no backend/external runtime dependency and has source-level negative tests. | Assertions authored; security review/browser inspection remain outstanding. |

## Separate local registry report — briefed, not repository-measured
The handoff reports a local registry with 30 components, wiring check PASS, zero errors, and one warning. Reported IDs: \`ledger\`, \`security\`, \`control-plane\`, \`bridge\`, \`local-ai\`, \`memory-bridge\`, \`consensus\`, \`room\`, \`form\`, \`avatar\`, \`physics\`, \`webcam\`, \`voice\`, \`hud\`, \`persistence\`, \`adversary\`, \`verifier\`, \`integration\`, \`deployment\`, \`docs\`, \`thousand-agent-orchestrator\`, \`github-poller\`, \`record-integrity\`, \`sophia-room\`, \`cookieless\`, \`thousand-year\`, \`swarm\`, \`cumulative-work\`, \`time-dilation\`, and \`lab-q1-robustness\`.

That registry and wiring report were not in the repository files inspected above and were not independently fetched in this task. Treat the IDs and PASS/0-error/1-warning result as Muse-reported local baseline, not GitHub-measured evidence.

## Mutual-verifier warning — retained
The reported warning is that \`adversary\` and \`consensus\` verify each other. This is a mutual-verifier pair, not independent verification. It remains unresolved. Independent attestation from Zach or a cross-family seat is still required. This branch does not alter the local registry or cosmetically rewire this pair.

## Measured in this repository task
- Main baseline commit: \`1dbfae0e41ddf90612453cd6509edf10a7f69abc\`.
- Existing canonical role source contains 16 enumerable definitions.
- Online unit reuses those IDs, titles, tasks, and dependencies.
- Online files are committed only on the feature branch.
- UI records dispatch state; it does not invoke workers.
- Local registry, local component wiring, hosting, local runtime, and egress posture are not measured here.

## Remaining inadequacies, owners, and fixes
| Inadequacy | Owner | Fix before closure |
|---|---|---|
| Attestor identity is operator-entered, not authenticated. | Zach / security owner | Specify signed approval/attestation, key custody, revocation, and independent verification tests. |
| Local 30-component registry is absent from this repository evidence set. | Zach / Muse | Export canonical registry and wiring report with hashes; review before adapter work. |
| Adversary/consensus mutual verification remains circular. | Zach / independent cross-family reviewer | Add independent attestation; retain warning until measured. |
| Swarm16 is not connected to the other named components. | Integration owner | Define versioned contracts and narrow adapters with tests; do not imply current connectivity. |
| No live LLM worker execution exists in this artifact. | Zach / runtime owner | If needed, design a separately reviewed execution boundary without weakening this static boundary. |
| Browser compatibility and hosted deployment are unmeasured. | Zach / Muse | Run Node/browser tests and separately approved static-host check. Pages remains owner-controlled. |
| Hash chain is unsigned and externally unanchored. | Security / evidence owner | Add independent signatures/anchors and tamper/replay verification before treating exports as authoritative. |

## Acceptance boundary
Passing Node tests establish only the tested deterministic state-machine invariants. They do not prove factual correctness, human identity, independent verification, local-registry wiring, hosted availability, or production security.
