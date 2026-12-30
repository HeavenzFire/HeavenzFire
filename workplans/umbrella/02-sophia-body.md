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
Manifest/version, exact sigil asset hashes and source provenance, handshake transcript with secrets redacted, permission diff, replay/expiry test counts, browser matrix, and named independent technical review. No real account/session credentials in fixtures.

## Safety and verification gates
- Branch-only. Never write to main, merge, or push to main.
- No spend, external contact, credential collection, or production deployment.
- Record claimed and measured separately; a source file or synthetic test is not production evidence.
- A named independent technical reviewer verifies exact commit, test execution, artifacts, and limitations; advisory personas are not mandatory technical signers.
## Handshake implementation and PR #360 renderer contract — 2026-12-16

- Added `sophia_handshake.py`: local in-memory state machine for consent-pending, challenge-issued, established, expired, revoked and disconnected states.
- Added `tests/test_sophia_handshake.py` and isolated workflow `.github/workflows/sophia-handshake-tests.yml`. The test suite contains nine cases covering direct-gesture assertion, exact origin/session binding, one-time nonce, challenge expiry, scoped capabilities, session expiry, revoke/disconnect, invalid origins, wildcard capabilities and restart fail-closed behavior.
- Added the corresponding renderer adapter in separate repository `HeavenzFire/EntangledMultimodalSystem-3` PR #360, branch `sophia/body-rigging-20261216`: `src/sophia_renderer_adapter.py` validates the shared `heavenzfire.avatar.rig.v1` envelope, session/origin/consent binding, sequence/TTL, canonical 13-joint IDs, finite/range-checked rotations and host bone-map declaration.
- PR #360 has a dedicated dependency-free workflow for body rig + adapter contract tests. Its broad existing CI is currently failing for unrelated environment/dependency reasons: PyAudio wheel build, missing `unittest-mock`, missing NumPy on Windows, plus lint parse errors. The isolated contract workflow must be checked separately.
- **Important security boundary:** `user_gesture=True` in the Python reference model is a host assertion, not browser-authenticated proof of a real click. The future MV3 integration must derive this from a trusted extension UI event and sender/tab metadata. No service-worker integration has yet been made.
- No live renderer, bone map, Muse/Meta API, medical data, medical model, diagnosis, or clinical outcome is implemented or claimed. The 13-joint rig is visual pose-target emulation only.