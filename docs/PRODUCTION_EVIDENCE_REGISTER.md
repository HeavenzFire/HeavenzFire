# Production Evidence Register

**Status: Initial register; no independent audit evidence has been accepted.**

| Evidence ID | Evidence requested | Current location/source | Status | Next action |
|---|---|---|---|---|
| PE-001 | Source commit and CI evidence | GitHub Actions for PR #256 | Partial | Preserve run IDs, logs, artifacts, and immutable commit SHA in audit storage |
| PE-002 | Admission-control design and negative-path tests | Agent Hive files on PR #256 | Partial | Independent security review and test bypass attempts |
| PE-003 | Worker isolation proof | PeerLink health operator attestation | Missing | Implement and independently validate enforceable isolation; do not rely on a boolean |
| PE-004 | Signed human approval | Workflow dispatch input and run metadata | Missing | Implement authenticated, scoped, expiring signed approval records |
| PE-005 | Kill-switch exercise | Environment variable configuration | Missing | Add independent control plane and record timed stop test |
| PE-006 | Resource telemetry | Operator-supplied estimates | Missing | Capture measured CPU, memory, network, runtime, and energy where measurable |
| PE-007 | Tamper-evident audit | PeerLink local JSONL journal | Partial | Centralize signed/chained events; test alteration, truncation, retention, and restore |
| PE-008 | Distributed queue and recovery | Single-host journal and in-memory maps | Missing | Add durable transactional storage, concurrency controls, failover tests |
| PE-009 | Software supply-chain inventory | Repository dependency and workflow files | Missing | Generate SBOM and scan dependencies, containers, and pinned Actions |
| PE-010 | Threat model and penetration test | Not present | Missing | Commission threat model and independent penetration test |
| PE-011 | Incident response and disaster recovery | Not present | Missing | Assign responders; approve and exercise runbooks |
| PE-012 | Privacy and vendor review | Not present | Missing | Inventory data flows, retention, subprocessors, and legal obligations |
| PE-013 | Independent certification report | Not present | Missing | Select qualified assessor and agree scope/period |

## Evidence acceptance rules
- Evidence must identify the exact release commit and collection time.
- A passing test is evidence only for the property actually tested.
- Screenshots and operator statements are corroborative, not substitutes for machine-verifiable records where required.
- Never include tokens, private keys, personal data, or raw prompts/responses unless an assessor has approved secure handling.
- Every exception requires a named risk owner, expiry date, compensating controls, and documented approval.
