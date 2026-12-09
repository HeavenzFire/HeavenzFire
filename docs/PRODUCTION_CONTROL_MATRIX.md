# Production Control Matrix

**Assessment basis:** repository code and workflow artifacts inspected on 2026-12-09. This is an engineering gap assessment, not an audit opinion. Status applies only to evidence visible in the repository; absence of evidence is not proof that an external setting does not exist.

| Control domain | Required outcome | Current evidence | Status |
|---|---|---|---|
| Governance and scope | Approved system boundary, owners, risk acceptance | Assurance plan drafted; no approved owner register or ISMS scope | Gap |
| Identity and access | MFA, least privilege, periodic review | Workflow uses read-only contents permission; external access configuration unverified | Partial |
| Source control | Protected branch, independent reviews, required checks | CI workflows exist; branch protection and reviewer rules unverified | Partial |
| CI/CD | Reproducible, reviewed, restricted release pipeline | Tests and container acceptance exist; Actions are not all pinned to immutable commit SHAs | Partial |
| Dependency security | Automated update and vulnerability monitoring | Dependabot configuration proposed in this branch; scan results unavailable | Gap |
| Application security | Threat model, SAST, secret scanning, penetration test | No completed independent security review or penetration-test evidence | Gap |
| Approval provenance | Signed, scoped, expiring approval | Workflow boolean and run metadata; not a signed approval artifact | Gap |
| Admission policy | Fail-closed per-task policy decision | Dispatch gate and negative-path tests in PR #256 | Partial |
| Worker isolation | Independently verified execution boundary | Operator-controlled health flag; no cryptographic or measured attestation | Gap |
| Resource governance | Enforced limits and measured telemetry | Configured estimates; no measured per-task energy accounting or host quotas | Gap |
| Kill switch | Independent, tested, observable emergency stop | Configuration flag only; no separate control-plane evidence | Gap |
| Audit | Central tamper-evident records and retention | Single-host append-only JSONL journal; no centralized immutable store or retention proof | Partial |
| Queue durability | Multi-instance persistence and concurrency safety | Single-host journal and in-memory task maps; no distributed locking/failover evidence | Gap |
| Reliability | Load, fault-injection, recovery and SLO evidence | Unit and container acceptance checks exist; production SLO and recovery evidence absent | Partial |
| Incident response | On-call, triage, escalation, breach procedures | Reporting policy drafted; staffed response process and exercises not evidenced | Gap |
| Backup and DR | Tested restore, RPO/RTO and key recovery | No exercise evidence | Gap |
| Privacy | Data inventory, retention, deletion, vendor review | Not evidenced | Gap |
| Independent certification | External assessor report/certificate for defined scope | None | Gap |

## Release blockers
Do not enable production workloads until applicable Gap items are closed, independently reviewed, and linked to immutable evidence. Green CI validates only the test cases it executes; it does not establish controls that those tests do not exercise.

## Evidence record template
For every control, record control_id, owner, scope, status, risk, evidence_commit, workflow_run_url, artifact_hash, collected_at_utc, reviewer, reviewed_at_utc, exceptions, and remediation_issue.


## Repository governance observations

The GitHub repository metadata currently reports that this repository is public,
has no license selected, and has the issue tracker disabled. These settings may
be intentional for an open-source/profile repository, but they are not yet an
approved enterprise product-governance decision. Before production use, decide
whether the operational code belongs in a dedicated/private product
repository, select and review the applicable license, enable an appropriate
vulnerability-reporting channel, and establish a tracked remediation process.
The branch-protection API could not be inspected with the connected GitHub
integration, so branch protection is recorded as unverified—not assumed absent
or present.
