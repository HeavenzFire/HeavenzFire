# G4 Protection Layer — implementation and verification boundary

**Status:** implemented as dependency-free Python library primitives; integration and deployment are not claimed.

## Controls

- Record integrity: domain-separated SHA-256 over canonical UTF-8 JSON; sequential numbering and previous-hash links; strict envelope fields.
- Omission detection: compare observed sequence numbers to an independently supplied expected sequence and enforce caller-specified required fields.
- Cookieless surface: response-header baseline with CSP, no-store, no-referrer, restrictive permissions, and a validator rejecting Cookie/Set-Cookie headers.
- Age gate: only an explicit, verified upstream assertion plus a non-identifying evidence reference passes. Unknown, under-threshold, missing, or unverified evidence denies.

## Run

```sh
python -m unittest discover -s security/g4_protection/tests -v
```

## Adversarial test matrix

The test suite exercises payload tampering, deletion, reordering, forged links, unexpected envelope fields, non-finite JSON, boolean sequence confusion, missing sequence numbers, missing/empty required fields, cookie injection, missing no-store, missing/unknown/under-age/unverified age evidence, and invalid policy thresholds.

## Security limitations — explicit

1. A hash chain detects edits only relative to a trusted checkpoint. An attacker able to rewrite the entire chain can recompute it. Anchor the head hash externally (e.g. independently held signature/checkpoint) for rollback and wholesale-rewrite resistance.
2. Completeness detection is only as strong as the independently generated expected sequence and required-field policy. This library cannot detect an event that was never expected or recorded.
3. Header constants and validation are not proof of a deployed zero-telemetry application. The web server, reverse proxy, CDN, frontend dependencies, DNS, and hosting platform must be separately audited for egress, analytics, cookies, and tracking. Apply headers to every success/error/redirect path.
4. The age gate does not verify identity, calculate age, or authenticate providers. The integrating application must authenticate the upstream verifier, define jurisdiction/purpose/threshold, minimize retention, and prevent bypass on every protected route. Never treat a client-supplied boolean as trusted evidence.
5. This is not a production security certification. Independent review, integration tests, dependency/build audit, runtime egress capture, and deployment verification remain required.
