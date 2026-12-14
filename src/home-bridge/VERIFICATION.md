# Agent 59 Home Bridge — Verification Record

## Observed local run

- Runtime: Node.js v24.22.1 on Windows (ZDH).
- Commands: node --check home-bridge.cjs; npm test.
- Result: 20 tests passed, 0 failed, 0 skipped.
- No third-party runtime dependencies.

## Test coverage

- Local address policy rejects public addresses, DNS names, and link-local metadata ranges.
- Plain HTTP is restricted to loopback; private-LAN Home Assistant requires HTTPS.
- Duplicate allowlist entries and unsupported services are rejected.
- Read access and returned attributes are separately allowlisted.
- No actuation call occurs before explicit confirmation.
- Declined, missing, expired, replayed, and consumed approvals do not execute.
- Service data rejects entity injection, unapproved fields, wrong types, and out-of-range values.
- Request-ID replay prevention survives process restart and concurrent duplicate submissions.
- Pending approval capacity is enforced under concurrency; expiry is rechecked after the confirmation callback returns.
- Rejected capability requests are audited.
- Hash-chain verification, tamper detection, truncated-log startup refusal, and bearer-token exclusion.

## Evidence boundaries

- The Home Assistant transport is mocked. No live Home Assistant instance was contacted.
- No physical device was actuated.
- The confirmation callback was tested as an injected decision function; a production authenticated local confirmation UI is still required.
- The GitHub Actions workflow is included for CI; its run result must be checked after the branch/PR is pushed.
- Hash chaining detects partial or accidental tampering; it does not defeat an attacker able to rewrite the entire audit file and recompute every hash.
