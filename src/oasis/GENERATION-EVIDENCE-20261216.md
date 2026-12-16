# OASIS generation wiring — evidence packet

- Repository: `HeavenzFire/HeavenzFire`
- Branch: `oasis/image-studio-generation-20261216`
- PR: #378 (draft, open, unmerged)
- Tested implementation head: `1d95c44aa418d8a838416b330e64d5cbf5a5f6ae`
- Test workflow: [49905343462](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49905343462)
- Test job: 153803481611
- Runtime: Python 3.12
- Result: **21 passed, 0 failed**.
- Current branch head after documentation-only README/evidence additions: `52b37abf2d643d9c094b8d5738bef4a20f6d8047`.
- The implementation and test files were unchanged after the tested head; the later commits update README/evidence only.

## Implemented

- `src/oasis/generation.py`: local SQLite job state machine for queued/running/succeeded/failed/cancelled.
- Canonical immutable request config snapshot and idempotency-key collision detection.
- Explicit retry of failed jobs; cancellation of queued jobs only.
- Recovery of interrupted running jobs as failed after restart; retry requires an explicit call.
- Provider injection only; no provider, credential, network client, remote URL import, or telemetry bundled.
- Output size and media-signature validation; atomic write under an explicitly configured OASIS library root.
- Generated asset imported through `OASISBridge` for content hash/cache integrity.
- Local provenance record binds provider ID/version, prompt hash, config hash, and output hash.
- `tests/test_oasis_generation.py`: eight deterministic fake-provider tests, alongside 13 existing bridge tests.

## Exact test coverage

- 8 generation lifecycle tests: config snapshot/idempotency; local fake-provider import; explicit retry; queued cancellation; invalid retry transition; interrupted-job recovery; output-root containment; media-signature mismatch; output-size limit.
- 13 existing OASIS bridge tests.
- Total measured by GitHub Actions: 21/21 passed.

## Honest limitations

- No image-generation model or production provider is included.
- No real generation clip/image was created by a remote provider.
- No distributed queue, cross-process worker lease, concurrent provider cancellation, or multi-host coordination.
- Synchronous provider calls cannot be interrupted after running; cancellation applies only to queued jobs.
- The provider interface is a trust boundary. Any separately installed adapter requires its own privacy, egress, dependency, licensing, and threat review.
- The fake provider's PNG bytes are a test fixture, not a valid decoded image or visual-quality test.
- No production UI integration or live generation flow is claimed.
- Self-hosted deployment must enforce egress default-deny outside this local orchestrator.

## Independent verification status

GitHub Actions measured 21 passing tests on the exact implementation head. Muse has not independently rerun this branch; mark the count as claimed for independent sign-off until that rerun occurs. No merge, deployment, external contact, spend, or main write.
