# OASIS: wire AI image-library generation path

**Repository:** HeavenzFire/HeavenzFire
**Branch:** oasis/image-studio-generation-20261216
**Base:** main
**Status:** planning/contract draft; no implementation or test pass claimed.

## First build
Trace the existing M2 library/studio data path and introduce a provider-neutral generation job contract: immutable prompt/config snapshot, provider capability declaration, queued/running/succeeded/failed/cancelled states, output provenance, content hash, retry/idempotency semantics, and local asset import. Keep generation disconnected until an explicit adapter is selected.

## Proposed test command
`npm test; first integration test uses a deterministic fake provider to prove request-to-job-to-asset lifecycle, retry idempotency, cancellation, and failure isolation without external network calls.`

## Evidence packet
M2 baseline commit, adapter contract, fake-provider transcript, asset hashes, job-state coverage, no-network test proof, and separate list of real-provider work still unwired.

## Safety and verification gates
- Branch-only. Never write to main, merge, or push to main.
- No spend, external contact, credential collection, or production deployment.
- Record claimed and measured separately; a source file or synthetic test is not production evidence.
- Muse independently verifies exact commit, test execution, artifacts, and limitations.
