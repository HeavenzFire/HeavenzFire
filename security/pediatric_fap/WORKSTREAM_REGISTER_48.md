# HeavenzFire life and asset protection workstream register

**Coordinator model:** one sequential coordinator in this chat. A lane is a named scope, not an independently running GPT agent, process, or dispatched worker.

**Safety boundary:** synthetic fixtures only. Branch-only. No main writes, merges, contact, spending, public posts, publishing, deployment, payments, destructive disk operations, or sponsor outreach. Sponsor packet remains draft-only. Payment execution remains disabled.

**Evidence rule:** a lane is EXECUTED only when changed artifacts and tests/workflow evidence are tied to an exact commit. BASELINE means existing artifacts were inspected; it is not certification. QUEUED means scoped but not executed in this increment. BLOCKED means a prerequisite prevents safe completion.

## Domain A — life safety and pediatric assistance

| ID | Workstream | Scope and acceptance evidence |
|---|---|---|
| W01 | Pediatric FAP-first | Hospital FAP precedence; pending/unknown FAP abstains; synthetic decision matrix |
| W02 | Ternary signed authorization | DENY/ABSTAIN/ALLOW composition; fail-closed signature and scope tests |
| W03 | Atomic coordinator claims | Concurrent claim, lease expiry, idempotency and nonce-consumption tests |
| W04 | Evidence ledger | Append-only hash chain, replay/tamper detection and independent recomputation |
| W05 | Gyroid/fractal control plane | Deterministic geometry; topology never overrides policy; numerical/property tests |
| W06 | Sponsor packet — draft only | Claims register, diligence questions, no recipient, no send |
| W07 | Privacy/minimal data | Data minimization, no telemetry default, secret/PII scanning and retention review |
| W08 | Clinical-safety boundaries | No diagnosis; qualified human review; emergency-care boundary and unsafe-state tests |
| W09 | Legal issue-spotting | Texas nonprofit/charitable-purpose, privacy, child-safeguarding and fiscal-sponsor issue list; qualified counsel review remains external |
| W10 | Ed25519 key management | Explicit trust roots, principal/key binding, rotation, revocation, expiry and cross-runtime vectors |
| W11 | Identity assurance | Principal lifecycle, authenticator assurance, recovery and identity/key binding tests |
| W12 | CI/test evidence | Pinned actions, least permissions, exact-HEAD test evidence and reproducible commands |
| W13 | Independent verification | Separate verifier, independent checkpoints, recomputation and fail-closed behavior |
| W14 | Threat model | Assets, boundaries, attacker capabilities, abuse cases, mitigations and residual risk |
| W15 | Data retention | Data classes, purpose, TTL, hold exceptions, deletion authorization and testable schedules |
| W16 | Accessibility/family experience | WCAG-oriented keyboard, screen-reader, plain-language and low-bandwidth tests |
| W17 | Texas pilot readiness | Texas-specific readiness checklist, dependencies, no launch absent external approvals |
| W18 | Financial controls | Segregation of duties, restricted-fund accounting and payment-disabled invariant |
| W19 | Incident response | Triage, containment, evidence preservation, recovery and synthetic tabletop exercises |
| W20 | Documentation/evidence | Decision records, provenance, runbooks, claims register and artifact-to-commit mapping |

## Domain B — asset protection and continuity

| ID | Workstream | Scope and acceptance evidence |
|---|---|---|
| W21 | Rootkeeper disk diagnostics | Read-only inspection, symlink rejection, bounded reads and synthetic fixtures |
| W22 | Rootkeeper dry-run repair planner | Verified backup/rollback gates; no repair executor |
| W23 | Backup integrity | Content hashes, manifest validation, object verification and corruption tests |
| W24 | Restore rehearsal | Synthetic restore simulation, expected-hash checks and rollback evidence; no live disk writes |
| W25 | Filesystem safety boundary | Path validation, regular-file checks, TOCTOU defenses and bounded resource use |
| W26 | Asset inventory | Local-only inventory schema, provenance and owner-controlled export |
| W27 | Configuration integrity | Signed/versioned configuration proposals, drift detection and rollback plan |
| W28 | Secrets hygiene | No private-key persistence, secret scanning, redaction and rotation procedures |
| W29 | Supply-chain integrity | Dependency inventory, pinned actions, provenance and vulnerability review |
| W30 | Runtime resilience | Restart recovery, bounded queues, health checks and graceful degradation |

## Domain C — identity, authorization and coordination

| ID | Workstream | Scope and acceptance evidence |
|---|---|---|
| W31 | Capability registry | Canonical capability IDs, typed inputs/outputs, side effects and risk labels |
| W32 | Authorization policy map | Principal/action/resource/scope binding and deny-overrides tests |
| W33 | Delegation boundaries | Explicit limited delegation, expiry, revocation and no privilege amplification |
| W34 | Coordinator fairness | Queue ordering, starvation bounds, cancellation and lease recovery |
| W35 | Idempotent execution | Stable idempotency keys, replay handling and duplicate-effect prevention |
| W36 | Worker isolation | Least privilege, bounded resource budgets and synthetic isolation tests |

## Domain D — privacy, governance and operational readiness

| ID | Workstream | Scope and acceptance evidence |
|---|---|---|
| W37 | Consent and guardianship | Authority provenance, consent scope, expiry and withdrawal behavior |
| W38 | Data subject access | Local export, correction workflow and provenance-preserving records |
| W39 | Privacy threat review | Data-flow map, third-party boundary inventory and no-telemetry verification |
| W40 | Texas compliance map | Issue register for charitable solicitation, privacy, child safety and fiscal sponsorship |
| W41 | Sponsor diligence | Written criteria, fee/conflict questions and draft-only packet controls |
| W42 | Pilot operations | Staffing, escalation, support coverage and go/no-go gates |
| W43 | Family communications | Accessible notices, status explanations and no misleading certainty |
| W44 | Complaints and appeals | Human review, correction, escalation and non-retaliation process |

## Domain E — independent assurance

| ID | Workstream | Scope and acceptance evidence |
|---|---|---|
| W45 | Adversarial regression | Synthetic abuse cases, fuzzing and negative-path coverage |
| W46 | Independent security review | Separate reviewer, findings register and remediation evidence |
| W47 | Operational metrics | Privacy-preserving reliability metrics; no behavioral profiling or telemetry |
| W48 | Release/evidence gate | Exact branch/HEAD, CI run SHA, test counts, known limitations and explicit no-deploy gate |

## Initial status ledger

Status below is deliberately conservative and refers to this branch's inspected artifacts and the latest completed CI evidence.

- EXECUTED artifact deliverables: W08 clinical-safety boundary draft; W09 legal issue-spotting draft; W10 Node/Python Ed25519 cross-runtime verifier, canonical-byte vector, and coordinator integration tests; W12 exact-HEAD CI; W15 retention draft; W16 accessibility acceptance criteria; W18 payment-disabled financial controls; W19 incident-response draft; W20 48-lane register; W21/W22/W23 Rootkeeper disk, backup, and manifest hardening with synthetic tests.
- BASELINE VERIFIED: W01–W06, W11, W14, W30, W34, W35 where existing source/tests were inspected and/or included in the expanded CI suite. This does not mean production certification.
- W10 limitation: Node/Python Ed25519 verification now uses a versioned public snapshot publisher with exclusive publisher locking and monotonic generations, plus a Python verifier that reloads before each signature check and rejects stale/malformed/rolled-back snapshots. The host must invoke the publisher after every registry mutation and protect its directory; the digest is not a signature, generation rollback protection is in-process only, and a durable anti-rollback anchor, Windows secure-file support, key custody, and independent security review remain outstanding.
- QUEUED: W07, W13, W24–W29, W31–W33, W36–W48 except where explicitly recorded above.
- BLOCKED: W17 Texas pilot launch/readiness approval remains NO-GO pending sponsor, qualified legal and clinical approvals, privacy/accessibility review, independent security assurance, operational staffing, and financial governance. Production clinical operation, legal sign-off, independent third-party certification, real data, payment/disbursement and live disk repair remain outside this synthetic-only increment.
- DISPATCHED GPT agents: zero verified. One assistant coordinator performs sequential work; CI jobs are automated test runners, not GPT agents.

Status counts (mutually exclusive, by primary lane status): 12 executed artifact deliverables; 11 baseline verified; 24 queued; 1 blocked; 0 dispatched GPT agents.

## Workstream change protocol

1. Read the actual branch ref and exact HEAD immediately before each write.
2. Inspect existing semantics and tests before editing.
3. Keep each write scoped to one lane or non-overlapping file set.
4. Never overwrite a concurrent branch movement; stop and re-read if HEAD changes.
5. Record changed paths, starting base, resulting commit, final branch HEAD and exact-HEAD CI evidence.
6. A green workflow on an earlier commit does not validate a later commit.
