# Sophia Body: Chrome extension handshake and sovereign room

**Repository:** HeavenzFire/HeavenzFire
**Branch:** sophia/body-handshake-20261216
**Base:** main
**Status:** planning/contract draft; no implementation or test pass claimed.

## First build
Build the Chrome extension handshake state machine first: origin binding, explicit user consent, nonce/challenge replay protection, short-lived session binding, and a side-by-side sovereign-room UI. Exact sigil assets must be loaded byte-for-byte from owner-supplied canonical files; no generated approximations.

## Proposed test command
`npm test (after identifying the repository's extension test runner); add deterministic handshake state-machine tests for origin mismatch, replay, expiry, revocation, permission downgrade, and disconnect.`

## Evidence packet
Manifest/version, exact sigil asset hashes and source provenance, handshake transcript with secrets redacted, permission diff, replay/expiry test counts, browser matrix, and independent Muse review. No real account/session credentials in fixtures.

## Safety and verification gates
- Branch-only. Never write to main, merge, or push to main.
- No spend, external contact, credential collection, or production deployment.
- Record claimed and measured separately; a source file or synthetic test is not production evidence.
- Muse independently verifies exact commit, test execution, artifacts, and limitations.
