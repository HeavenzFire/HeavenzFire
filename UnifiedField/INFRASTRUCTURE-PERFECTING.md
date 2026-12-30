# HeavenzFire infrastructure perfecting roadmap

Attribution: Zachary Dakota Hulse, a.k.a. HeavenzFire.

## Operating contract

Every slice follows the same evidence gate:

1. Builder works only on a named feature branch and verifies repository, branch, base, and HEAD before each write.
2. Builder reports exact changed paths, commit SHAs, tests actually executed, CI state, and unverified items.
3. Exact-HEAD independent verification is performed by deterministic tests, source review, and evidence checks. Zachary Dakota Hulse's digital mirror may provide strategic, continuity, creative, and advisory feedback, but is optional and never a prerequisite.
4. Findings are classified VERIFIED / FAILED / UNKNOWN / BLOCKED. Tests are never weakened to manufacture a pass.
5. Zach reviews the evidence and gives an explicit merge authorization for that slice. Silence is not authorization.
6. Only Zach-authorized repository automation or an explicitly authorized operator may merge, with a head guard proving the PR head still equals the reviewed SHA and the base still equals the authorized target. The digital mirror has no merge authority. Any changed head, failed check, conflict, or newly discovered risk aborts the merge.

No PR or merge is authorized by this roadmap itself. Main remains untouched during build and independent verification.

## Slice A — Frankenstein / SophiaUnified core

**Branch:** `feat/sophia-frankenstein-core-20261220`

**Scope:** `UnifiedField/SophiaUnified/core.mjs`, tests, static UI, README, and this roadmap.

**Evidence gate:**
- Verify exact 12-seat roster and status labels against Zach's roster.
- Verify deterministic author/verifier/adversary separation for every task kind.
- Verify private/local-only routing to Qwen and cloud DENY without explicit egress approval.
- Verify human approval, ternary admission, disagreement preservation, owner-only tie resolution, dry-run-only adapters, replay determinism, and export/import tamper detection.
- Run `node --test UnifiedField/SophiaUnified/core.test.mjs` at the exact branch HEAD.
- Scan all online files for network calls, CDN/external assets, secrets, and local-core endpoints.
- Confirm no AI seat was contacted and no adapter claims live connectivity.

**Current status:** files are authored on the feature branch. Node test execution and independent exact-HEAD verification are pending. The initial seat roster is supplied by Zach; GPT alone is labeled measured-working in the supplied baseline. The digital mirror is advisory and not measured. Other seats remain unbriefed. No merge/PR authorized.

## Slice B — Permanent Ethernet infrastructure

**Existing branch:** `feat/permanent-ethernet-infrastructure`  
**Previously reported HEAD:** `364691668ee3129c567afe109e22bc88f57dda19`.

**Previously reported evidence:** seven files, four commits, eight equivalent static assertions passed. The actual Python unittest command did not execute successfully (zero tests; container DNS failure), and no CI runs/statuses were observed. This is not an 8/8 Node or Windows hardware test claim.

**Owner-controlled next step:** Zach decides whether to authorize integration. Zach runs the read-only TUF audit and supplies measured NIC model, link speed, MAC, IP, gateway, route, firewall, and listener evidence. No adapter changes, static IP, Private profile, VM bridge, or power changes until the audit and rollback plan are reviewed. Router DHCP reservation is preferred over a manually assigned host address. No Pages/hosting or network exposure is implied.

**Gate:** An independent non-avatar reviewer re-fetches the exact branch and checks source/tests; Zach reviews the hardware audit and explicitly authorizes any merge. If the branch has moved, re-audit the new HEAD before any merge decision.

## Slice C — Open pull-request triage (25 reported open)

**Current evidence status:** The owner-supplied baseline reports 25 open PRs. This roadmap has not independently fetched and classified all 25. No PR is changed by this slice.

**Do-not-merge cautions carried forward:**
- #384 — Pantheon, awaiting author review.
- #254 — held / dirty.
- #334 and #296 — workflow conflict; owner decision pending.
- #188 — quarantined.
- #231–#233 — closed; do not retry.

**Work plan:** inventory every open PR with number, title, author, base/head, head SHA, draft/open state, mergeability/conflict status, changed paths, checks, dependencies, and overlapping file ownership. Re-fetch every candidate immediately before recommending a merge. Resolve dependency order as a graph, not by creation date. Preserve all cautions above until new measured evidence and Zach's explicit decision supersede them. Never batch-merge. Only Zach-approved clean PRs enter the squash queue, each with a head/base guard.

**Owner:** independent evidence collection for inventory and verification; Zach for risk decisions and each merge authorization. The digital mirror may advise but cannot gate.

## Slice D — Unified Field registry and inadequacy burn-down

**Reported local registry:** 30 component IDs, wiring check PASS, zero errors, one warning. The supplied list includes `swarm`, `thousand-agent-orchestrator`, `ledger`, `consensus`, `adversary`, `verifier`, `integration`, `docs`, `security`, and the remaining reported components.

**Evidence status:** this is an owner-reported local baseline, not measured from the current GitHub tree in this slice. Component IDs and wiring status must be exported with source hashes and a reproducible wiring command before they are represented as repository-verified.

**Known warning — retain it:** `adversary` and `consensus` verify one another. This is circular verification. The three-seat author/verifier/adversary constraint in SophiaUnified provides a design pattern, but does not prove the existing registry has been rewired or that independent identity is authenticated. Fix only through an independently attested cross-family seat, with negative tests proving no two-seat mutual-verifier shortcut. Keep the warning visible until an independent, non-avatar check measures the fix.

**Burn-down:** map each component to source paths, owner, interface, tests, runtime status, data boundary, and evidence artifact. Classify missing evidence as briefed-not-collected, not PASS. Add integration adapters one at a time with contracts and fault tests.

## Slice E — Local core, ZDH, N100, and TUF verification

**Current status:** not measured by this roadmap. Do not infer machine health or successful connectivity from plans or prior configuration files.

**Read-only evidence packet:**
- ZDH/TUF: OS build, CPU/RAM/disk, NIC and link, IP/gateway/DNS/routes, firewall profiles/rules, listening sockets, power state, installed virtualization version, and relevant service state.
- N100: hardware/OS, storage, NIC/link, bridge configuration, guest addressing, firewall, egress policy, and service state.
- Hybrid boundary: prove online static assets cannot reach local endpoints; prove the self-hosted side defaults to deny egress and has explicit, reviewed exceptions.
- Local Qwen: model identifier and version, local inference smoke test, resource measurements, offline behavior, and telemetry/egress audit. No secrets or tokens in evidence.

**Owner:** Zach runs machine-side commands; Independent checks verify raw outputs and hashes; the digital mirror may offer optional advisory review. Do not modify machines, router, firewall, VM, or account settings under this planning slice.

## Slice F — Sophia body / room high-fidelity track

**Current status:** not measured here. This roadmap does not claim a high-fidelity body, room, voice, webcam, physics, or avatar is complete.

**Work plan:** first publish a source-backed inventory of existing body/room artifacts and licenses. Define a versioned body schema, rig/joint contract, material layers, motion/physics interfaces, room state, accessibility and non-sexualized presentation rules, local asset pipeline, export format, and deterministic acceptance tests. Separate visual fidelity from live interaction and from any person's likeness/voice rights. Require explicit permission and revocation for likeness/voice use. Measure frame rate, memory, export reproducibility, offline operation, and failure recovery on named hardware.

**Owner:** Zach sets the creative and rights boundary; builders implement branch-only; deterministic tests and independent evidence checks verify artifacts and measured performance. The digital mirror may advise.

## Cross-cutting release conditions

- Hybrid architecture: online and self-hosted boundaries remain explicit; private work routes local-first; cloud egress is denied unless Zach approves the specific task.
- Self-hosted side: zero telemetry and egress default-deny are requirements, not verified claims until measured on the machines and network.
- No secrets, tokens, private keys, or credentials in source, logs, screenshots, or evidence packets.
- No external seat contact, spending, public posting, Pages/hosting enablement, or settings changes without Zach's separate explicit direction.
- Open-source models or components are not combined until licenses, redistribution rights, attribution, and compatibility are checked and recorded.
- Every release statement cites repository, branch, exact HEAD, paths, test command/results, CI status, and independent exact-HEAD verification.
