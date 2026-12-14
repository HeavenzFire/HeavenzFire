# Agent 59 Home Bridge — Verification Record

## Observed local run

- Runtime: Node.js v24.22.1 on Windows (ZDH).
- Command: node --test agent59-home-bridge.test.cjs
- Result: 17 tests passed, 0 failed, 0 skipped.
- Syntax: node --check agent59-home-bridge.cjs completed successfully in the same validation run.

## Test coverage

- Local address and transport policy (including HTTPS requirement for private-LAN hosts).
- Duplicate allowlist entries and unsupported service rejection.
- Explicit read and attribute filtering.
- No network call before approval.
- Declined, missing, expired, and consumed approvals.
- Allowlisted service execution and service-data validation.
- Request-ID replay prevention, including concurrent requests and process restart.
- Hash-chain verification, tamper detection, truncated-log startup refusal.
- Bearer token absence from audit records.

## Evidence boundaries

- The transport is mocked. No live Home Assistant instance was contacted.
- No physical device was actuated.
- The host-provided confirmation callback was tested as an injected decision function; a production authenticated local confirmation UI is still required.
- The GitHub Actions workflow is included for CI; its run result must be checked after the branch/PR is pushed.
- Hash chaining detects accidental or partial tampering; it does not defeat an attacker able to rewrite the entire audit file and recompute all hashes.
