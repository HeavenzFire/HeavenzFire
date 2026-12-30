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
- A named independent technical reviewer verifies exact commit, test execution, artifacts, and limitations; advisory personas are not mandatory technical signers.
## Generation wiring — 2026-12-16

- Baseline OASIS implementation exists at `src/oasis/` (local image index/cache); this branch now adds `src/oasis/generation.py` and `tests/test_oasis_generation.py`.
- The generation coordinator persists local job states in SQLite, freezes config snapshots, checks idempotency collisions, supports explicit failed-job retry and queued cancellation, recovers interrupted jobs as failed, validates image signature/size, atomically writes beneath a configured library root, and imports through OASISBridge.
- Provider is injected; no generation model, remote adapter, credential, network client, or telemetry is bundled. Fake-provider fixtures are not visual-generation quality evidence.
- GitHub Actions exact implementation head `1d95c44aa418d8a838416b330e64d5cbf5a5f6ae`, run `49905343462`: **21 passed, 0 failed** (12 existing bridge tests + 9 generation tests).
- Later commits `52b37abf2d643d9c094b8d5738bef4a20f6d8047` and `753ffb6ee80f4a43ea6a58f10256deba7bb12b7c` are README/evidence documentation only; implementation and tests are unchanged from the tested head.
- Independent reviewer rerun remains pending. No production provider, model, UI generation path, remote call, or production readiness is claimed.