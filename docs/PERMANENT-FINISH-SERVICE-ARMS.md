# Permanent finish service arms

Status: configured branch-only workers; not production services.

Six bounded arms extend existing validation: integration (Unified Field reducer regression); workflow (Dots runner syntax and worker contract tests); dots (existing Dots cron declaration and hash-chain tests); pediatric (reference tests plus OFF-switch audit); security (loopback security/consent and zero-egress tests); ledger (synthetic pediatric ledger and Dots chain tests).

Existing Dots remains scheduled every six hours. This workflow adds a daily serialized pass at 03:41 UTC, relevant PR triggers, and manual dispatch. Dots cron inspection proves configuration only, not a completed scheduled run.

Every arm records owner, trigger, kill criteria, evidence artifact, fail-closed behavior, and zero-telemetry operation. A self-hosted Linux x64 runner is required; there is no hosted fallback. If none is online, jobs remain queued. Read-only permissions; no secrets, remote inference, payment adapter, application telemetry, or outbound service calls. Each subprocess has a 4-minute timeout; job cap 12 minutes; matrix concurrency 1; overlapping runs on a ref cancel older runs; artifact retention 14 days.

Pediatric hard stops: service, payment execution, external contact, and public communications must all remain false in the example configuration and owner decision register. Any true switch fails. No intake, award, disbursement, contact, publication, or deployment.

PASS means only repository-local checks passed on the exact commit. It does not prove funding, settlement, family receipt, sponsor status, legal compliance, or production readiness. Synthetic ledger events remain assertions, not external proof.

| Worker | Owner | Schedule/trigger | Kill criteria | Evidence | Fail closed | Operation |
|---|---|---|---|---|---|---|
| integration | Maintainers; Zach accountable | Daily 03:41 UTC; PR; dispatch | 4m command; 12m job | integration-arm.json | Missing count/failure => FAIL | No telemetry/network; self-hosted |
| workflow | Same | Daily; PR; dispatch | Same | workflow-arm.json | Syntax/test failure => FAIL | No telemetry/network; self-hosted |
| dots | Same | Daily; PR; dispatch; Dots every 6h | Same | dots-proof-arm.json | Cron config is not a run | No telemetry/network; self-hosted |
| pediatric | Zach retains owner authority | Daily; pediatric PR; dispatch | Same | pediatric-guardian-arm.json | Any switch true/missing => FAIL | Synthetic only; self-hosted |
| security | Maintainers; Zach accountable | Daily; security PR; dispatch | Same | security-consent-arm.json | Any test failure => FAIL | Loopback only; self-hosted |
| ledger | Maintainers; Zach accountable | Daily; ledger PR; dispatch | Same | ledger-arm.json | Integrity/test failure => FAIL | Synthetic only; self-hosted |

Configured workflow is not a completed scheduled execution. Runner availability and a successful scheduled run remain unverified. No merge or external action is authorized.
