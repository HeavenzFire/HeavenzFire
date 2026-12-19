# HeavenzFire Umbrella Protection Ledger

**Author:** Zachary Dakota Hulse a.k.a. HeavenzFire  
**Status:** branch-only reference implementation; synthetic fixtures only  
**Purpose:** separate evidence, eligibility, consent, active coverage, and outcomes without exposing personal information.

## What this is

A local SQLite ledger and test suite for five workstreams: missing children, pediatric support, digital independence, Sophia integration, and OASIS ecosystem.

The ledger is not a case-management system, clinical system, missing-person registry, payment system, identity service, or proof that any person is currently protected.

## Counting gates

A record is counted in active protection only when all are true:

1. Eligibility is verified.
2. Consent is active and has an opaque consent-record reference.
3. Coverage is active.
4. A non-empty opaque service reference is recorded.
5. A non-empty opaque evidence reference is recorded.

Verified outcomes are a separate metric. An evidence record, test pass, PR merge, or proposed service is not itself a protected beneficiary.

Direct and indirect counts are reported separately. Their groups can overlap and must not be added without cross-workstream reconciliation. The same opaque HMAC token is counted once within each requested scope, and a token/workstream pair cannot be registered twice.

## Privacy contract

- No names, birth dates, addresses, phone numbers, emails, case numbers, medical records, immigration identifiers, biometrics, or re-identification keys are accepted or stored.
- The database stores only a random record ID, a 64-character HMAC-SHA256 deduplication token, bounded status values, and domain-prefixed opaque consent/service/evidence references.
- Generate the HMAC token inside an owner-controlled local boundary using a secret held outside the database and source tree. Raw identity material must never be logged, persisted, or passed to this ledger.
- Do not use public, shared, or guessable HMAC secrets. Token rotation and cross-key reconciliation are not implemented.
- Use synthetic fixtures only until independent privacy, legal, security, and operational review approves a real deployment design.
- Do not put child or patient data in GitHub issues, pull requests, CI logs, fixtures, or public exports.

## Audit and storage

Each mutation and its hash-chained audit event are committed in one SQLite transaction. On POSIX hosts the database file is tightened to owner-only mode 0600. Windows ACLs are not configured or verified by this code, and encryption at rest is not implemented. SQLite uses synchronous FULL. This implementation does not claim multi-host consensus, tamper-proof storage against a privileged local attacker, hardware-backed keys, backup recovery, or production availability. The hash chain is tamper-evident only if its head is independently anchored.

## Run

    python -m unittest discover -s umbrella_protection_ledger/tests -v

Python standard library only. No network, telemetry, cloud, external contact, payment, or deployment.

## Workstream status boundary

This ledger provides a shared measurement contract only. It does not complete or activate the five service lanes:

- Missing-children: public-source research ledger exists; no child-level service or verified beneficiary coverage.
- Pediatric support: signed-verification / dual-approval work remains draft and lacks production governance, key custody, legal/privacy review, staffing, and approved operations. Payment execution remains disabled.
- Digital independence: local packet and SQLite ledger prototype exists; HMAC is symmetric and distributed operation / independent security review remain outstanding.
- Sophia: a consent-bound reference model exists; browser extension integration and browser-host attestation remain unverified.
- OASIS: local generation path is not evidence of an active protection service or a live external provider.

## Workstream readiness snapshot

The file workstreams.json records the five current lanes, their tested revisions, CI run IDs, and unresolved blockers. It is a dated evidence snapshot, not a live status feed. Tests enforce that all five lanes remain activation-disabled and show zero verified beneficiaries until separate operational evidence is supplied.

## Evidence discipline

Report every engineering claim with repository, branch, exact head SHA, workflow run, and test counts. Distinguish code-level tests from independent review and operational acceptance. Beneficiary totals remain zero until actual, authorized service records satisfy every counting gate and are independently reconciled.
