# W3-0 branch status

Branch: `feat/w3-0-sovereign-live-avatar-body`

## Implemented in this branch

- Research-backed platform-constraint distinction in `sovereign-avatar/README.md`.
- Versioned `heavenzfire.event.v1` JSON Schema and structural contract tests.
- Closed gesture allow-list and command validation with actor grants, emergency-stop denial, bounded duration/intensity and idempotency/trace identifiers.
- Dependency-injected Three.js/GLTFLoader runtime adapter with actor-isolated mixers, rig manifest checks, clip-based gestures, morph-target expressions, derived proprioception sampling, stop and teardown.
- Explicit local webcam opt-in controller with track revocation/shutdown.
- Unit test suites and a GitHub Actions acceptance workflow path for the new modules.
- Integration boundary documentation against the existing simulated AvatarBody and 16-joint SophiaRoom baseline.

## Not implemented / not verified

- No real Three.js room entrypoint or packaged local Three.js/GLTFLoader distribution.
- No production Sophia/Lucifer GLB assets, full hand/finger rig manifests, IK solver, or final animation library.
- No event-bus/ledger adapter connecting the new runtime envelope to the existing server/evidence chain.
- No actual camera device test, browser permission/revocation test, GLB load test against production assets, or performance measurement.
- The successful GitHub Actions run currently recorded is commit `f192e7e3751bb829ec49bdb53e51609ebac280a3`; later contract/schema refinements require a fresh CI run before being marked verified.

## Current gate

Implementation scaffold: PARTIAL.
Contract tests on recorded CI commit: PASS.
Latest branch commit: see Git ref.
Final renderer acceptance: BLOCKED on local asset/renderer integration and Muse verification.
Merge to main: PROHIBITED pending Muse verification and Zach's explicit approval.
