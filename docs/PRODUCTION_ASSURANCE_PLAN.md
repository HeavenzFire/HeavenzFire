# Production Assurance and Independent Certification Plan

**Status: NOT CERTIFIED — engineering readiness work in progress**

This document defines a path to an independently assessed production release. It is not a certificate, audit opinion, SOC 2 report, ISO/IEC 27001 certificate, or claim of compliance.

## 1. Define the assurance scope
Initial scope:
- GitHub repository, source-control protections, CI/CD workflows, and release process.
- Cloud Agent Hive coordinator and admission-control code.
- PeerLink hub, peer identity/session handling, task queue, and journal.
- Worker host configuration and inference-only execution boundary.
- Secrets, signing keys, telemetry, audit records, backups, incident response, and recovery procedures.
- Operators and third-party services that can access or affect the above.

Explicitly exclude or separately assess model correctness, user endpoints, third-party model providers, host operating systems, and customer environments unless the assessor agrees they are in scope.

## 2. Select the external assurance target
NIST Cybersecurity Framework 2.0 is a risk-management framework and useful control map; it is not itself a product certification. Select the commercial assurance route with customers and a qualified assessor:
- SOC 2 Type I: point-in-time design assessment; SOC 2 Type II: operating effectiveness over an agreed observation period.
- ISO/IEC 27001: organizational information-security management system certification, requiring a defined ISMS scope and certification audit.
- Product-specific safety, privacy, or sector requirements may add assessments.

Do not advertise a certification, report, or compliance status until the authorized independent body has issued it and approved the exact scope and wording.

## 3. Non-negotiable production gates
A production release is blocked until applicable items have objective evidence and an accountable owner.

1. **Identity and access** — named owners; MFA; least privilege; separate admin/operator identities; periodic access reviews; protected production environment; dual control for sensitive changes.
2. **Source integrity** — protected default branch; required independent reviews; required CI checks; signed release tags/commits where feasible; dependency and secret scanning; no unreviewed direct production deployment.
3. **Approval provenance** — approvals attributable to an authorized reviewer, bound to exact action/task/configuration digests, time-limited, non-replayable, and cryptographically verifiable. A workflow checkbox, actor name, or run ID alone is not a signed approval.
4. **Worker isolation** — independently tested process/container/VM boundary; no worker access to controller secrets, host filesystem, arbitrary shell, or privileged APIs; measured and versioned isolation evidence. An environment variable or self-attestation is not proof of isolation.
5. **Execution policy** — every dispatch authorized server-side immediately before execution; deny/abstain fail-closed; policy version and inputs recorded; independent kill switch tested.
6. **Resource controls** — enforced CPU, memory, storage, network, concurrency, token, time, and cost ceilings; telemetry measured, not inferred from operator-entered estimates; exhaustion and runaway tests pass.
7. **Audit integrity** — append-only, access-controlled, tamper-evident central records; trusted timestamps; signed or chained records; retention, export, access review, and legal-hold rules; restore and integrity checks tested.
8. **Reliability** — persistent queue semantics; idempotency; bounded retries; lease recovery; multi-instance concurrency correctness; capacity and load tests; documented availability objectives and failure modes.
9. **Secure development** — threat model; security design review; SAST, dependency, secret, and container scans; SBOM; vulnerability triage; approved patch SLAs; independent penetration test with findings closed or risk-accepted.
10. **Operations** — monitored alerts; on-call ownership; incident response and breach-notification procedures; backup/restore; disaster recovery; key rotation; change management; operator training; periodic exercises.
11. **Privacy and data governance** — data inventory, classification, purpose limitation, retention/deletion, access controls, processor/vendor review, and jurisdiction-specific legal assessment.
12. **Independent assessment** — assessor-approved scope, evidence sampling, remediation, and written report/certificate.

## 4. Current known gaps
The Agent Hive admission change is a hardening increment, not a complete production security architecture. Current evidence does not establish:
- Cryptographically signed approval artifacts or independently authenticated approval authority.
- Cryptographic remote attestation of worker isolation.
- Measured per-task energy/runtime telemetry or enforced host-level resource quotas.
- Centrally managed, tamper-evident audit service with tested retention and recovery.
- Distributed durable queue/locking guarantees and multi-node failover.
- Independently operable production kill switch with a tested response-time objective.
- Complete secrets/key rotation automation and periodic access review.
- Completed threat model, penetration test, SBOM, privacy assessment, or independent audit.
- Repository branch-protection, environment-reviewer, and organization security settings; these require administrator verification in GitHub settings.

## 5. Evidence handling
For each control, preserve control ID, scope, owner, status, risk rating, exact source commit, workflow run, test report, configuration snapshot, collection timestamp, evidence integrity hash/storage location, reviewer, exceptions, and remediation ticket.

Never store live secrets or unredacted personal data in the evidence bundle. Keep audit evidence separate from ordinary build artifacts and protect it from modification by the workload being audited.

## 6. Release decision
The release authority must record a signed go/no-go decision after:
- Critical/high security findings are closed or formally risk-accepted by an authorized risk owner.
- Required CI and security scans pass on the exact release commit.
- Production environment protections and reviewer requirements are verified.
- Backup restore, kill-switch, incident response, and rollback exercises pass.
- The independent assessor's required deliverables are received for the intended certification claim.

Until then, label releases experimental / not certified and do not connect them to safety-critical, regulated, or otherwise high-consequence workloads.
