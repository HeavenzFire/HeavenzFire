# W2-7 Master Verification Harness

**Status:** verification framework authored; source-draft verification is pending until exact artifacts are supplied or located on their owning branches.  
**Repository:** HeavenzFire/HeavenzFire  
**Branch:** feat/w2-7-master-verification-harness  
**Authority:** GPT authors/consolidates; Muse independently executes and records; Zach approves. Never merge this branch to main without Zach's explicit approval.

## 1. Non-negotiable verification contract

A claim is PASS only when an identified check was executed against an identified artifact revision and its raw result is retained. A checklist marked complete without an execution record is NOT_RUN. A test plan is not a test result. A mocked browser, synthetic origin, or stubbed API cannot establish production browser behavior.

Every test record MUST identify: test_id, draft_id, artifact path + revision/hash, environment, preconditions, command or procedure, expected result, observed result, status, timestamp (UTC), executor, evidence paths, and limitations. Missing required fields => INVALID, never PASS.

Statuses: PASS, FAIL, BLOCKED, NOT_RUN, INVALID, WAIVED. Waivers require named approver, rationale, scope, expiry, compensating control, and must never waive a critical security invariant.

## 2. Fractal execution model

Each scale runs the same contract and propagates failures upward:
- QUANTUM: assertions, boundary values, parsing, deterministic invariants.
- NANO: function/module behavior, rule evaluation, API contracts.
- MICRO: one draft's acceptance suite and negative controls.
- CELL: cross-draft compatibility, security boundaries, regression.
- MACRO: repository integration, reproducibility, release decision.

Parent PASS requires all mandatory child tests PASS. Any mandatory child FAIL, INVALID, or unwaived BLOCKED prevents parent PASS. Scale labels organize test scope; they do not claim quantum computing or autonomous worker deployment.

## 3. Draft acceptance matrix

### D01 — Gatekeeper audit / v1.3.0
Acceptance:
1. Policy decision is deterministic for identical normalized input and policy version.
2. Ternary outcomes are explicit: DENY (-1), ABSTAIN (0), ALLOW (+1); unknown, malformed, stale, or missing policy inputs do not become ALLOW.
3. Fail-closed behavior is tested for parse errors, unavailable policy, timeout, corrupt state, and version mismatch.
4. Every decision records policy/version, reason code, correlation ID, and input digest without leaking secrets or unnecessary personal data.
5. Authorization is checked at the enforcement point; UI-only restrictions do not count.
Negative controls: unknown action; missing identity; expired authorization; malformed policy; conflicting rules; tampered evidence; policy service unavailable; replayed stale approval. Expected: deny/abstain safely, no side effect.
Evidence: gatekeeper unit report, decision table, mutation-test report, redacted structured decision logs, policy fixture hashes.
Not established until implementation is located and executed.

### D02 — Owned-origin Service Worker template
Acceptance:
1. Registration is attempted only from a secure context and a same-origin hosted script URL with valid scope.
2. Scope is bounded to the owned origin/path; no claim that a worker can be installed into chatgpt.com or muse.ai from a console/userscript.
3. Install, activate, update, waiting-worker, controller-change, and unregister lifecycle behavior is covered.
4. Cache versioning, stale asset handling, offline behavior, rollback, and storage quota failures are deterministic and documented.
5. Network interception is limited to declared owned-origin routes; no credential capture or cross-origin interception.
Negative controls: cross-origin script; insecure context; scope escalation; invalid MIME; registration denied; corrupt cache; offline first install; old worker after update. Expected: registration rejected or safe fallback; no privilege expansion.
Evidence: browser/version, origin ownership proof (redacted), served headers, registration scope, lifecycle trace, network capture, cache inventory, cleanup result.
An HTTPS localhost/dev harness proves only the test origin, not a third-party origin.

### D03 — Console snippet pack
Acceptance:
1. Every snippet states purpose, supported browser/runtime, required permissions, side effects, reversibility, and expected output.
2. Snippets are idempotent where claimed and do not silently persist, exfiltrate, or weaken browser security.
3. Destructive operations require explicit preview/confirmation; safe dry-run path exists where feasible.
4. Inputs are validated; errors are bounded and actionable; no eval/new Function or unsafe HTML injection unless specifically justified and threat-reviewed.
Negative controls: missing selector, hostile string input, repeated execution, permission denied, CSP restriction, malformed URL, empty page, unexpected DOM shape. Expected: bounded error/no unauthorized mutation.
Evidence: exact snippet hash, browser console transcript, before/after state, network diff, cleanup/reversal proof.

### D04 — Verification harness
Acceptance:
1. Manifest schema and required test fields validate.
2. Unknown statuses, duplicate IDs, missing evidence, and PASS without execution metadata are rejected.
3. Negative-control tests demonstrate that invalid PASS claims are detected.
4. Runner exits nonzero on invalid manifest/evidence or failed mandatory checks.
5. Results are deterministic and machine-readable; raw output is retained.
Negative controls: empty manifest; duplicate test ID; unsupported status; PASS missing observed result; PASS missing executor; path traversal evidence path; fabricated/nonexistent evidence file.
Evidence: self-test output, unit test report, manifest validation report, exit codes, harness version/hash.

### D05 — uBlock / hosts rules
Acceptance:
1. Every rule has explicit target, rationale, source, expected effect, and rollback path.
2. Rule syntax validates against the actual target engine/version; hosts syntax is separately validated.
3. Rules block only declared endpoints; no broad wildcard that breaks core functionality without explicit scope.
4. Negative controls prove unrelated essential domains remain reachable and intended telemetry endpoints are blocked in a controlled test.
5. DNS/cache/browser restart behavior and IPv4/IPv6 handling are covered where applicable.
Negative controls: benign same-domain path, similarly named unrelated host, IPv6 resolution, DNS cache, rule parser rejection, filter disabled, overlapping allow rule. Expected: no collateral blocking; uncertainty is reported.
Evidence: exact rule file/hash, engine/version, parser output, DNS resolution, request log, allowlist control, rollback transcript.
Hosts-file edits require a controlled disposable environment; never infer blocking solely from text inspection.

### D06 — Build-freedom checklist
Acceptance:
1. Every item is classified as verified, failed, blocked, or not run; no unchecked item defaults to success.
2. Each item has an observable check, owner, evidence pointer, and remediation.
3. Capability boundaries are technically accurate, especially same-origin Service Worker constraints.
4. Privacy/security claims distinguish local configuration from independently observed network behavior.
Negative controls: claim unsupported by evidence; stale screenshot; test performed on wrong origin; missing browser/version; checklist item with no procedure. Expected: INVALID/NOT_RUN, not PASS.
Evidence: signed-off checklist revision, per-item records, environment inventory, raw outputs.

### D07 — Sophia extension ability-parity shell
Acceptance:
1. Persona/asset specification is treated as product data and is versioned; no unapproved asset substitution.
2. Extension capability registry lists each ability, input/output contract, permissions, availability, and failure mode.
3. Parity tests compare actual supported operations, not descriptive labels or UI presence.
4. Audio/WebAudio tests cover permission denial, suspended AudioContext, autoplay restrictions, device absence, sample-rate changes, decode errors, and cleanup.
5. No microphone/audio capture without explicit user action and clear permission; no covert recording or persistence.
6. Cross-browser capability detection reports unsupported features accurately and provides graceful fallback.
Negative controls: denied audio permission; missing API; blocked autoplay; malformed audio; disconnected output device; duplicate initialization; teardown/reinitialize; capability claimed but handler absent. Expected: explicit unavailable/error state, no false parity.
Evidence: exact branch/commit and asset spec hash; browser matrix; permission state; AudioContext state; test tones generated by test fixture (not copyrighted music); API capability report; lifecycle logs; visual diff approved against reference.
Visual identity and operational ability parity are separate gates.

## 4. Cross-draft integration tests

I01: Gatekeeper decision is enforced before any snippet, service-worker update, filter mutation, or extension capability with external side effects.
I02: deny/abstain decisions produce no side effect; verify using observable state/network diffs.
I03: evidence schema is consistent across all draft suites; test IDs and artifact revisions are unique.
I04: privacy baseline: no undeclared network destinations, credential exposure, telemetry, or data extraction.
I05: rollback/cleanup returns disposable test environment to recorded baseline.
I06: capability claims match runtime evidence; documentation-only claims are not runtime proof.
I07: branch integration is tested in an isolated worktree/sandbox and does not alter main or owning feature branches.

## 5. Evidence format and naming

Directory: `verification/evidence/W2-7/<run-id>/<draft-id>/`

Run ID: `W2-7_<UTC-YYYYMMDDTHHMMSSZ>_<short-commit>`

Files:
- `<test-id>_<artifact-slug>_environment.json`
- `<test-id>_<artifact-slug>_result.json`
- `<test-id>_<artifact-slug>_stdout.txt`
- `<test-id>_<artifact-slug>_stderr.txt`
- `<test-id>_<artifact-slug>_network.har` (redacted; only when applicable)
- `<test-id>_<artifact-slug>_screenshot.png` (only when useful)
- `SHA256SUMS.txt`
- `run-summary.json`

Use UTC ISO-8601 timestamps. Hash exact artifact bytes and evidence files with SHA-256. Preserve raw outputs; create redacted copies for sharing and document redactions. Never put secrets, tokens, cookies, private keys, or unredacted personal data in evidence. Evidence paths must remain inside the run directory; reject traversal and symlinks escaping it.

Result JSON schema is defined in `tools/w2_7/evidence.schema.json`. A PASS record requires execution timestamp, executor, environment, command/procedure, expected, observed, artifact revision, and at least one existing evidence file.

## 6. Defect severity and triage

- S0 Critical: unauthorized external side effect, credential/data exfiltration, privilege escape, destructive uncontrolled action, or false ALLOW at security boundary. Stop affected work; no waiver for release.
- S1 High: security boundary bypass, cross-origin/scope escalation, broad collateral blocking, persistent privacy violation, corrupted state without recovery. Block affected draft and integration.
- S2 Medium: material functionality failure, parity mismatch, reproducibility gap, broken rollback, incorrect user-facing status. Block affected acceptance gate unless explicitly scoped and approved with expiry.
- S3 Low: cosmetic, documentation clarity, non-material ergonomics. Track and fix before release if it obscures security/operation.
- S4 Informational: improvement or non-blocking observation.

Every defect record includes ID, severity, affected draft/test, artifact revision, reproduction, expected/observed, impact, scope, evidence, owner, containment, root cause, fix commit, retest, regression test, and closure approver. Triage order: contain S0/S1; preserve evidence; determine blast radius; assign owner; fix; add regression; rerun affected and cross-draft suites; close only with observable retest.

## 7. Regression suite structure

```
verification/
  manifest.json
  evidence/
    W2-7/
  schemas/
    test-result.schema.json
  suites/
    gatekeeper/
    owned-origin-sw/
    console-snippets/
    harness/
    network-rules/
    build-freedom/
    sophia-parity/
    integration/
  fixtures/
    positive/
    negative/
    malformed/
    boundary/
  reports/
```

Keep deterministic unit tests separate from browser/integration tests, security adversarial tests, performance tests, and manual human-review gates. Pin tool/runtime versions. Record seeds for randomized/property tests. Do not use live production accounts or real user data in negative-control tests.

## 8. Go / no-go gates

G0 Inventory: exact draft revisions and source paths identified. Missing artifact => BLOCKED, not PASS.
G1 Harness integrity: self-tests pass; manifest/evidence validation and negative controls pass.
G2 Per-draft: every mandatory acceptance check PASS; no S0/S1 open; no unapproved S2.
G3 Security: negative controls demonstrate fail-closed behavior, same-origin boundaries, no unauthorized side effects, and no undeclared egress.
G4 Integration: cross-draft and full regression pass on an immutable candidate commit.
G5 Independent verification: Muse reruns from a clean checkout, records environment and evidence, and reports discrepancies.
G6 Approval: Zach explicitly approves exact commit and scope.
G7 Release: separate authorized action; this worker does not merge or release.

Any failed gate => NO-GO. BLOCKED/NOT_RUN is not PASS. Approval is bound to commit SHA; any subsequent change invalidates affected approvals and requires rerun.

## 9. Muse independent verification checklist

- [ ] Checkout exact candidate branch and commit SHA; verify repository and branch.
- [ ] Confirm working tree clean before tests.
- [ ] Verify Python/runtime/browser versions and OS; record versions.
- [ ] Recompute SHA-256 for all source artifacts and compare manifest.
- [ ] Run harness self-tests and manifest validation; preserve stdout, stderr, and exit codes.
- [ ] Execute each draft's mandatory acceptance suite against its actual source artifact, not a paraphrase.
- [ ] Execute every negative control and confirm expected safe failure.
- [ ] Execute integration and regression suites.
- [ ] Verify no network egress or side effect outside declared test scope.
- [ ] Verify evidence paths, hashes, timestamps, and redaction.
- [ ] Independently classify defects; do not inherit GPT's PASS labels without rerunning.
- [ ] Produce signed/attributed verification summary with PASS/FAIL/BLOCKED/NOT_RUN counts.
- [ ] Report exact commit SHA; do not merge, push to main, publish, or approve on Zach's behalf.

## 10. Current verification truth

Repository discovery confirmed the target repository and default branch. The named draft artifacts were not found by the available default-branch code searches. Their owning branches and exact file paths have not yet been established. Therefore D01, D02, D03, D05, D06, and D07 are BLOCKED pending artifact discovery; D04 can be verified as a harness artifact after its self-tests are executed. This document is a specification, not evidence that any prior draft passes.
