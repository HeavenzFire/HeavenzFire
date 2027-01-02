# Release Readiness Checklist v1

**Status: HOLD — this checklist is a gate, not a release approval.**  
**Scope:** HeavenzFire repository release candidates and the Unified Field / Local Orchestrator lane.  
**Authority:** the designated human release owner makes the final go/no-go decision. A CI result, agent, or checklist completion does not grant release authority.

This checklist supplements, and does not supersede:
- [Production Assurance and Independent Certification Plan](../PRODUCTION_ASSURANCE_PLAN.md)
- [Production Control Matrix](../PRODUCTION_CONTROL_MATRIX.md)
- [Production Evidence Register](../PRODUCTION_EVIDENCE_REGISTER.md)
- [Agent governance contract](../../AGENTS.md)

## 1. Candidate identity and provenance

- [ ] Confirm the exact repository, candidate branch, and full 40-character HEAD SHA.
- [ ] Confirm the candidate is on the authorized working branch; do not release from an unreviewed worktree or a moving branch name.
- [ ] Record the base commit and complete candidate diff; explain every changed file.
- [ ] Confirm the working tree is clean and no generated, ignored, or untracked files are silently required.
- [ ] Confirm the candidate commit is the exact commit tested by every required workflow. A run on a parent, sibling, earlier, or later commit is not evidence for this candidate.
- [ ] Record author, committer, commit timestamp, source ref, and signature-verification result. An unsigned commit must be recorded as unsigned, not described as authenticated.
- [ ] Preserve immutable links and collection timestamps for the commit, workflow runs, logs, test reports, and artifact digests.

## 2. CI and test evidence

- [ ] Enumerate every required workflow and check from repository policy and release scope; do not infer requirements from whichever checks happen to run.
- [ ] Require terminal `success` on the exact candidate SHA for every required check.
- [ ] Treat `queued`, `pending`, `in_progress`, `skipped`, `cancelled`, `timed_out`, `action_required`, missing, and unknown results as NOT PASS.
- [ ] Inspect job-level results and test summaries; a green workflow with skipped or absent required coverage is insufficient.
- [ ] Run the narrow regression suite and the full relevant suite from a clean checkout of the candidate SHA.
- [ ] Record exact commands, runtime/tool versions, OS/architecture, test counts (passed/failed/skipped), exit codes, and logs.
- [ ] Repeat critical deterministic and recovery tests where flakiness or concurrency is in scope.
- [ ] Confirm the test matrix covers negative paths, malformed input, replay, tampering, concurrency, timeouts, resource exhaustion, cancellation, restart, and recovery as applicable.
- [ ] Verify that test fixtures and test-only bypasses cannot be enabled in a production configuration.

### Current Local Orchestrator CI command set

The workflow `.github/workflows/unified-field-local-orchestrator.yml` currently defines the following checks. Re-read that workflow at the candidate SHA before relying on this list; it can change.

```sh
node --check UnifiedField/LocalOrchestrator/orchestrator.cjs
node --check UnifiedField/LocalOrchestrator/task-ledger.cjs
node --check UnifiedField/LocalOrchestrator/worker-lease-registry.cjs
node --check UnifiedField/LocalOrchestrator/worker-agent.cjs
node --check UnifiedField/PeerLink/peerlink-client.cjs
node --check UnifiedField/QuantumLab/sixteen-role-orchestrator.cjs
node --check UnifiedField/QuantumLab/nodlink-network.cjs
node --test UnifiedField/LocalOrchestrator/orchestrator.test.cjs
node --test UnifiedField/LocalOrchestrator/worker-lease-registry.test.cjs
node --test UnifiedField/LocalOrchestrator/worker-lease-api.test.cjs
node --test UnifiedField/LocalOrchestrator/worker-agent.test.cjs
node --test UnifiedField/LocalOrchestrator/dpapi-approval-verifier.test.cjs
node --test UnifiedField/QuantumLab/sixteen-role-orchestrator.test.cjs
node --test UnifiedField/QuantumLab/nodlink-network.test.cjs
node --test UnifiedField/QuantumLab/quantum-orchestrator-bridge.test.cjs
python -m unittest -v
PYTHONPATH=UnifiedField/QuantumLab python -m unittest discover -s UnifiedField/QuantumLab/quantum/tests -v
```

The Python shared-registry command runs from `UnifiedField/QuantumLab/coordination`, as specified in the workflow. Do not run the list from a different working directory without adjusting and recording the command.

## 3. Security, privacy, and supply chain

- [ ] Review the complete diff for credentials, private keys, tokens, personal data, unsafe defaults, debug endpoints, and accidental data export.
- [ ] Confirm least-privilege workflow permissions and immutable action pins; document every exception.
- [ ] Obtain current dependency, secret, static-analysis, container, and license-scan results for the exact candidate.
- [ ] Generate and retain an SBOM with a digest; identify dependency provenance and known vulnerabilities.
- [ ] Confirm threat model, security review, vulnerability triage, and remediation ownership are current.
- [ ] Verify production authentication, authorization, MFA, operator separation, access review, and environment protections independently in GitHub and deployment settings.
- [ ] Verify approval provenance is authenticated, scoped to the exact action/configuration digest, time-limited, non-replayable, and independently verifiable.
- [ ] Verify worker isolation and resource ceilings through independent enforcement and tests; do not accept a worker-reported health flag as proof.
- [ ] Verify data inventory, purpose, minimization, retention, deletion, residency, and processor/vendor obligations for the intended deployment.
- [ ] Record unresolved findings with severity, named risk owner, expiry, compensating controls, and explicit risk acceptance. Critical findings block release.

## 4. Reliability, backup, and operational readiness

- [ ] Demonstrate durable queue and journal behavior under crash, restart, duplicate delivery, concurrent writers, stale leases, and partial writes.
- [ ] Verify journal inspection is non-mutating and incomplete-tail handling preserves original bytes as evidence.
- [ ] Exercise backup creation and restore from a separately held copy; verify restored content by digest and application-level integrity checks.
- [ ] Record measured recovery point (RPO) and recovery time (RTO); do not claim targets without timed exercises.
- [ ] Exercise rollback to a known-good artifact and configuration; record the exact rollback target and observed duration.
- [ ] Exercise the independently operable emergency stop / kill switch and record trigger, propagation, observed stop time, and residual work.
- [ ] Verify monitoring, alert routing, on-call ownership, incident response, escalation, and operator runbooks with a recorded exercise.
- [ ] Confirm resource, concurrency, rate, storage, network, and cost limits are enforced at the host/control-plane boundary, not merely configured as estimates.
- [ ] Verify graceful degradation and offline/partition behavior where applicable; document data-loss and reconciliation semantics.

## 5. Release artifact and change control

- [ ] Build from the exact reviewed commit in a clean, reproducible environment.
- [ ] Record build inputs, toolchain versions, artifact digest, SBOM digest, and provenance/attestation.
- [ ] Verify artifact signatures against an independently controlled trust root where signing is supported.
- [ ] Confirm version, changelog, migration plan, compatibility notes, known limitations, and operator instructions.
- [ ] Confirm no deployment, publication, external notification, payment, or irreversible action is triggered by the verification process itself.
- [ ] Obtain required independent review and explicit release-owner approval for the exact artifact digest and deployment scope.
- [ ] Keep release creation and deployment as separate, explicitly authorized actions.

## 6. Evidence record (one record per candidate)

Record these fields in the approved evidence store; never put secret values in this record.

| Field | Required value |
|---|---|
| Repository | Full owner/name |
| Candidate ref | Immutable tag or full commit SHA |
| Base commit | Full SHA |
| Diff | Immutable comparison URL and changed-file count |
| Workflow evidence | Workflow name, run ID, URL, exact head SHA, conclusion |
| Test evidence | Command, environment, pass/fail/skip counts, exit code |
| Artifact | Name, version, SHA-256 digest, provenance |
| SBOM | Location and digest |
| Security findings | IDs, severity, disposition, risk owner |
| Recovery evidence | Backup digest, restore result, measured RPO/RTO |
| Review | Independent reviewer and timestamp |
| Decision | GO / NO-GO / HOLD, authorized owner, scope, timestamp |

## 7. Decision rule

**GO** only when all applicable mandatory gates have evidence for the exact candidate, independent review is complete, critical/high findings are closed or explicitly accepted by an authorized risk owner, and the release owner records approval for the exact artifact digest and scope.

**NO-GO / HOLD** if evidence is missing, stale, mismatched to the candidate SHA, unverifiable, or only self-attested; if required checks are not terminal-success; or if a mandatory safety, privacy, security, recovery, or governance gate remains open.

A successful CI run proves only the properties exercised by that run. It does not establish enterprise production readiness, independent certification, legal compliance, or safe operation in a high-consequence environment.

## 8. Repository-specific release caveats observed during this work

At the time this checklist was added, repository metadata reported the repository as public, without a selected license, and with GitHub Issues disabled. These facts require an explicit product-governance decision before treating this repository as the distribution home for an enterprise product. The repository's branch protection and required-review configuration must be verified by an authorized administrator; API visibility limitations are not evidence that those controls are either enabled or disabled.

The production assurance plan and control matrix currently identify material gaps in signed approvals, independently verified worker isolation, enforced resource quotas, centralized tamper-evident audit retention, distributed queue/failover, independent kill-switch operation, secrets/key lifecycle, threat modeling, penetration testing, SBOM, privacy assessment, backup/DR exercises, and independent certification. This checklist does not mark any of those gaps closed.
