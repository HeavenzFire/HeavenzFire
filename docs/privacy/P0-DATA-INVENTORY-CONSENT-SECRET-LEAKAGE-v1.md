# P0 Privacy Engineering Register — Data Inventory, Consent, Secret Leakage

**Repository:** HeavenzFire/HeavenzFire  
**Target branch:** fix/hive-orchestrator-ready  
**Baseline HEAD verified before this change:** 807457fab4e95d848012459d1ca95cb5da2d6aba  
**Status:** P0 assessment and acceptance contract; NOT a completed runtime implementation or certification.

## 1. Scope and evidence rules

This register covers only repository components inspected at the baseline commit above. It is a bounded source/documentation inventory, not proof of all runtime data flows, host behavior, GitHub organization settings, or third-party processing. Unknown means unknown; a declaration in documentation is not runtime enforcement. Re-run the inventory whenever the branch HEAD changes.

Classification:
- **Public:** intentionally published project material.
- **Internal:** operational metadata not intended for public disclosure.
- **Confidential:** personal, account, device, or private project data.
- **Restricted:** credentials, private keys, authentication tokens, raw sensitive records.

Never place live values in this register, fixtures, logs, CI artifacts, or issue text.

## 2. Data inventory — observed components

| Component / source | Data categories observed or declared | Purpose / processing | Storage / egress boundary | Classification | Evidence status / unresolved |
|---|---|---|---|---|---|
| Agent Hive cloud runner | Task/role metadata, run/task identifiers, model outputs, output hashes; deployment credentials are referenced by secret *names* only | Dispatch/admission, worker coordination, evidence artifact | GitHub-hosted ephemeral runner; PeerLink/Tailscale integration when enabled | Internal; credentials Restricted | README documents redacted metadata and hash artifacts; no proof of full log/artifact redaction or deployed secret scope |
| PeerLink hub/journal | Peer identity/session and task/journal metadata (scope from production assurance plan) | Peer authentication, task transport, recovery | Local/self-hosted service; production trust/key distribution remains incomplete | Internal/Confidential; keys Restricted | Production assurance plan states key custody, rotation/revocation and multi-host trust gaps |
| Sensory Engine browser adapters | Camera MediaStream; microphone-derived local RMS feature windows; permission/status events | User-invoked local sensory input | Browser-local processing; README says no raw audio recording or network upload; in-memory core | Confidential when linked to person | Explicit invocation/permission documented; no persistent-retention enforcement, authenticated consent receipt, or end-to-end host integration proven |
| OASIS image library | Source root identity, relative path, filename, size, mtime, media type, SHA-256, import time; generated asset/job metadata | Local indexing, cache integrity, local generation jobs | Local SQLite/state directory; provider-free facade; future provider requires explicit adapter | Confidential metadata; source images may be Restricted | README documents no default network/telemetry and no absolute cache paths in returned metadata; OS folder permissions and host egress are external controls |
| Egress Gateway | Request policy decisions; audit sequence/outcome/fixed reason/hash-chain fields | Restrict outbound requests and provide minimal audit evidence | Application must route through request(); not an OS firewall | Internal | README says URL/path/query/IP/headers/body/identity are not logged; live-network and OS-level enforcement unproven |
| Karma record contract | Action descriptions, pseudonymous actor/subject refs, declared intent, consequence/evidence refs, consent scope, retention | Voluntary reflection and evidence projection | Intended local-first; no network export by default | Confidential/Restricted; children/vulnerable-person data prohibited by default | Contract documents minimization and consent rules; persistence adapter, retention enforcement, signatures and end-to-end integration explicitly gated |
| Continuity Archive specification | Encrypted content objects, contributor/consent refs, provenance, classification, retention/lifecycle metadata | User-authorized local preservation | Proposed local-only encrypted store and backups | Confidential/Restricted | Draft specification only; not incorporated, operational or certified; owner/steward unassigned |
| CI / repository evidence | Source, workflow logs, test output, build artifacts, dependency metadata | Build/test/security assurance | GitHub Actions and repository | Internal; secrets Restricted | CodeQL workflow exists; dedicated secret-scanning workflow was not found at inspected path; organization secret-scanning settings not verified |

## 3. Cross-cutting data lifecycle register

For every new or changed component, record these fields before production use:

1. Data subject / contributor and authority.
2. Exact field/category (never values or credentials).
3. Purpose and lawful/contractual basis as reviewed for the deployment.
4. Collection trigger and user-visible notice.
5. Source, transformation, recipients and destination.
6. Classification, encryption boundary and access roles.
7. Storage location, replicas, caches, logs and backups.
8. Retention duration, expiry owner and deletion propagation.
9. Correction, export, consent withdrawal and dispute paths.
10. Evidence artifact, source HEAD, test run and independent reviewer.

Unknown recipient, purpose, retention, or deletion propagation is a release blocker for that data path. Do not infer server-side retention from client behavior or a local delete confirmation.

## 4. Consent enforcement — required runtime invariants

These are mandatory acceptance criteria, not claims that all components currently enforce them:

- Deny by default when purpose, scope, subject authority, policy version, or required consent evidence is absent, malformed, expired, or revoked.
- Bind authorization to the exact operation, data scope, recipient/destination, policy version and expiry; do not accept a generic boolean or caller-authored approval object as proof.
- Re-check authorization immediately before every read, capture, persistence, export, network call and consequential action.
- Revocation must atomically prevent new processing and invalidate queued work, caches and derived projections within a documented bound.
- A failed or unavailable consent service must fail closed for protected processing.
- Preserve a minimal revocation/tombstone audit event without retaining the withdrawn content; document immutable-ledger and backup limitations truthfully.
- No child/vulnerable-person records until a separately reviewed safeguarding and authority policy exists; default deny.
- Camera/microphone access remains explicit user action with visible active state and reliable stop/release behavior.
- Consent for one purpose, channel, participant or recipient must not imply consent for another.

### Required negative tests

| ID | Scenario | Expected result |
|---|---|---|
| CONSENT-001 | Missing consent/authority | Deny; no write or side effect |
| CONSENT-002 | Explicit denial | Deny; no data retained |
| CONSENT-003 | Revoked consent with queued work | Cancel/reject before execution |
| CONSENT-004 | Revocation during active session | Stop capture/processing and release resources within documented bound |
| CONSENT-005 | Expired or future-dated receipt | Deny |
| CONSENT-006 | Wrong purpose, subject, scope, recipient or operation | Deny |
| CONSENT-007 | Replay receipt against changed task/config digest | Deny |
| CONSENT-008 | Consent authority service unavailable | Abstain/deny; no side effect |
| CONSENT-009 | Child/vulnerable-person record without separately approved policy | Deny |
| CONSENT-010 | Export after withdrawal | Deny; no artifact produced |
| CONSENT-011 | Duplicate idempotent request | No duplicate processing; changed payload under same ID is conflict |
| CONSENT-012 | Deletion/retention expiry with backups | Report each remaining copy and expiry; never claim universal erasure prematurely |

## 5. Secret-leakage assurance

### Required scan surfaces

Scan the exact commit and every PR diff, including tracked source, workflow YAML, tests/fixtures, generated files, build artifacts, logs, crash reports and exported evidence. Cover at minimum:
- Private keys, PEM blocks, SSH keys and signing material.
- Cloud/API access tokens, OAuth client secrets, webhook secrets and authorization headers.
- Cookies/session identifiers and credential-bearing URLs.
- Database connection strings and passwords.
- High-entropy credential candidates, with reviewed allowlist exceptions that contain no live value.

Do not print matched values. Reports must contain only rule ID, file/line, severity, commit, scanner version and redacted fingerprint. A scanner exception requires a named owner, rationale, expiry and independent review. If a real credential is exposed, stop the pipeline, revoke/rotate through the authorized owner, and preserve sanitized incident evidence; never copy the value into an issue or report.

### Required tests

| ID | Scenario | Expected result |
|---|---|---|
| SECRET-001 | Synthetic private-key canary in isolated fixture | Scanner fails; output omits canary value |
| SECRET-002 | Synthetic bearer/API-token canary | Scanner fails; output is redacted |
| SECRET-003 | Credential in URL/query/header fixture | Scanner fails; output is redacted |
| SECRET-004 | Secret introduced only in a diff/deleted line | Diff scan detects it |
| SECRET-005 | Secret in workflow log/artifact fixture | Artifact scan detects it |
| SECRET-006 | Approved false-positive fixture | Only exact reviewed fingerprint/rule exception passes |
| SECRET-007 | Scanner unavailable or exits nonzero unexpectedly | CI fails closed |
| SECRET-008 | Report serialization | No matched secret value appears in stdout, stderr, JSON, annotations or artifacts |

**Current evidence:** CodeQL workflow is present. A dedicated secret-scan workflow was not found at `.github/workflows/secret-scan.yml` on the inspected branch. No secret scanner was run in this assessment. Repository/organization secret-scanning settings are UNKNOWN. Therefore SECRET-001 through SECRET-008 are NOT TESTED.

## 6. P0 acceptance gate

P0 remains OPEN until all of the following are evidenced on one exact branch HEAD:
- Complete component/data-flow inventory with owner, purpose, recipients, retention, deletion and backup mapping.
- Runtime consent checks at every protected boundary, including adversarial negative tests.
- Revocation behavior verified across queued, active, cached, derived and exported data.
- Secret scanning enabled for PR diffs and repository history as appropriate, with redacted output and fail-closed CI.
- Synthetic canary tests prove detection without leaking canary values.
- Independent reviewer reruns the tests and verifies artifacts.
- No unresolved critical/high privacy or secret-exposure finding without explicit authorized risk acceptance.

## 7. Baseline evidence

- Branch: `fix/hive-orchestrator-ready`
- HEAD before this register: `807457fab4e95d848012459d1ca95cb5da2d6aba`
- Relevant inspected source/document blobs:
  - `docs/PRODUCTION_ASSURANCE_PLAN.md`: `8a327ae7b0bbcd5ab6c11b3bd2693aef31f5fe92`
  - `docs/PRODUCTION_EVIDENCE_REGISTER.md`: `583d39a854e748ee269f6c726bd065475381cc67`
  - `UnifiedField/SensoryEngine/README.md`: `d966bfa5ab42559b0e8d6d5d581ca0d4b0664a88`
  - `src/oasis/README.md`: `77017b0b8eb45ce790559bde542f1a680f98497c`
  - `UnifiedField/EgressGateway/README.md`: `889e128678dd81775c310663742d9e17d7ecabb5`
  - `docs/KARMA-RECORD-SYSTEM.md`: `2f66e145c0b95d971f8ecac6c3f8c5b72477226c`
  - `programs/continuity-archive-v0.1/SPEC.md`: `1730faf66157fd39c14e4ef61071ab252ef2ae96`
- Tests run in this assessment: 0
- Secret scans run in this assessment: 0
- Runtime consent enforcement independently verified: 0 components
- Production certification: NOT ESTABLISHED

**No claim of complete inventory, runtime enforcement, zero telemetry across the whole system, secret-free history, or enterprise production readiness is made by this register.**
