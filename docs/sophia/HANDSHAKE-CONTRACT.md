# Sophia local handshake contract — design only

**Status:** next-step contract; no handshake implementation, medical model, body renderer, sigil asset, or clinical function is claimed.
**Repository:** HeavenzFire/HeavenzFire
**Branch:** sophia/body-handshake-20261216

## 1. Existing integration point

The repository already contains a Manifest V3 extension at `UnifiedField/BrowserBridge/manifest.json`, a service worker at `UnifiedField/BrowserBridge/background.js`, and a Node test runner through `UnifiedField/BrowserBridge/package.json` / `devtools-extension.test.cjs`. The extension currently uses activeTab + scripting and loopback-only host permissions; this Sophia branch has not yet integrated a handshake into that extension.

No canonical Sophia sigil asset bundle or source/hash manifest was found in the inspected extension directory. Do not synthesize replacement sigils; use only owner-supplied canonical assets with verified hashes.

## 2. Scope and hard boundaries

This workstream's first executable increment is a local consent-and-freshness handshake only. It is not a body simulator, anatomy renderer, diagnostic model, treatment recommender, clinical device, or substitute for a clinician.

- Medical emulation scope only if a later, explicitly approved module requires it; this handshake stores no medical data.
- No explicit/sexual simulation, sexualized body depiction, or non-consensual embodiment.
- No diagnosis, treatment recommendation, risk score, or clinical efficacy claim.
- No patient record, biometric, health identifier, or identifiable voice data in fixtures, logs, extension storage, or Git.
- No cloud endpoint, analytics, telemetry, tracking, or background upload.
- No automatic permission expansion or origin wildcard.

## 3. Handshake state machine

Suggested states:
- `UNBOUND`: no origin or consent binding.
- `CONSENT_PENDING`: a local UI has displayed purpose and scope; no capability is active.
- `CHALLENGE_ISSUED`: a cryptographically random one-time nonce is bound to exact origin, session ID, purpose, and short expiry.
- `ESTABLISHED`: challenge completed within expiry and user consent remains active.
- `EXPIRED`: TTL elapsed; all capabilities are invalid.
- `REVOKED`: user or policy revoked the session.
- `DISCONNECTED`: tab closed, navigation changed origin, extension context lost, or permission was downgraded.

Only these transitions are permitted:
- UNBOUND → CONSENT_PENDING after a direct user gesture.
- CONSENT_PENDING → CHALLENGE_ISSUED after explicit consent.
- CHALLENGE_ISSUED → ESTABLISHED after exact origin/session/nonce match before expiry.
- Any active state → EXPIRED / REVOKED / DISCONNECTED on the corresponding event.
- No implicit re-establishment after expiry, revocation, navigation, restart, or permission downgrade.

## 4. Origin, consent, and challenge rules

- Derive the page origin from trusted browser sender/tab metadata; never trust an origin string supplied by the page.
- Bind scheme + hostname + port exactly. Reject wildcard, opaque, `null`, `file:`, and unapproved non-loopback HTTP origins.
- Require a direct user gesture and an explicit consent record naming the purpose, data classes, capability scope, duration, and revoke control.
- Generate a fresh nonce using browser cryptographic randomness; minimum 256 bits.
- Nonce is single-use, session-bound, origin-bound, and expires within 60 seconds.
- Session lifetime is short (proposed maximum 5 minutes) and cannot outlive the consent grant.
- Store state only in extension-session memory; service-worker restart invalidates the session and requires new user consent.
- Revoke on tab close, origin change, extension permission downgrade, user action, policy change, or timeout.
- A successful nonce echo proves freshness and possession of the challenge only. It is **not** identity authentication or authorization. A future cryptographic identity proof must bind to the Independence Layer's separately governed coordinator identity and authorization contracts.

## 5. Permission boundary

The handshake returns a scoped session reference, not arbitrary authority. Every subsequent operation must:
- name a declared capability;
- match the exact bound origin and session;
- pass the host's independent policy/capability gate;
- remain within the consented purpose and time budget;
- fail closed on unknown schema, stale session, missing evidence, or unavailable policy.

A session cannot grant access to medical records, sensors, microphone, camera, filesystem, or external network by itself. Each such permission requires a separate browser permission and a separate user action.

## 6. Deterministic acceptance tests

Before UI/body work, test:
1. exact-origin match; scheme/port/host mismatch rejection;
2. direct-consent required; absent or revoked consent rejection;
3. challenge nonce single-use and replay rejection;
4. expiry boundary and clock-skew handling;
5. session cannot outlive consent;
6. tab close, navigation, service-worker restart, and disconnect invalidate session;
7. permission downgrade revokes the session;
8. unknown capability and origin wildcard are rejected;
9. no medical data or secrets are serialized/logged;
10. no network, telemetry, or persistent storage calls occur;
11. DENY/ABSTAIN from the independent policy gate cannot be promoted by handshake success.

## 7. Implementation order

1. Freeze this contract and add pure deterministic state-machine tests.
2. Integrate the state machine into the existing MV3 background worker using trusted sender/tab metadata.
3. Add a minimal side-by-side review UI that shows consent scope, origin, expiry, and revoke state; no body rendering.
4. Add canonical sigil assets only after Zach supplies the original files and confirms names; record SHA-256 and provenance.
5. Consider any medical emulation adapter only after a separate intended-use, privacy, safety, and independent-review gate.

**Current status:** design-only. No implementation/test pass is claimed for Sophia handshake. The next measurable milestone is the deterministic state-machine test suite, not a medical/body simulation.

## Executable local reference implementation — 2026-12-16

The design now has a pure-standard-library reference implementation at `sophia_handshake.py` with deterministic tests in `tests/test_sophia_handshake.py`.

- Explicit consent and direct user gesture are required before challenge issuance.
- Exact origin, session ID and one-time 256-bit-class random nonce are bound together; challenge expires after 60 seconds.
- Established sessions expire after 5 minutes and authorize only the explicitly consented capability IDs.
- Wildcard, opaque, `file:`, and non-loopback HTTP origins are rejected; HTTPS origins are exact-match only.
- Revoke, disconnect, expiry and a process/worker restart fail closed. State is in memory only; no persistence or network call exists.
- Snapshot omits the challenge nonce. The handshake does not store medical information and does not provide identity authentication; it proves freshness/session possession only.

## Connected renderer contract — PR #360

The body-rig branch in `HeavenzFire/EntangledMultimodalSystem-3`, PR #360, branch `sophia/body-rigging-20261216`, head at integration start `4f55eec612620ab1fa33946f077afb64c633bac6`, defines the 13 canonical joint IDs and visual pose vocabulary. The same PR now adds `src/sophia_renderer_adapter.py` and `tests/test_sophia_renderer_adapter.py`.

The adapter accepts `heavenzfire.avatar.rig.v1` pose commands only after the host supplies trusted actual-origin metadata, an established handshake session ID, active consent and a monotonic sequence. It rejects stale/replayed commands, wildcard or mismatched origins, unknown joints, duplicate targets, non-finite/out-of-range rotations, and incomplete or duplicate host bone maps. Renderer axes, handedness and degrees are explicit requirements.

**Important integration boundary:** the two repository PRs are connected by a shared protocol contract, not yet by a live extension-to-renderer transport. The Python handshake is an executable reference model; it is not yet wired into the MV3 service worker. PR #360's adapter validates commands and host bone-map declarations but does not implement a renderer or claim Muse/Meta armature access. A platform-authorized renderer, real bone map and end-to-end browser test remain blockers.
### Reference-model limitation

`LocalHandshake.grant_consent(user_gesture=True, ...)` checks a caller-supplied boolean. It does not independently attest a real browser click. Production MV3 wiring must derive the gesture from a trusted extension UI event, verify the sender extension ID and tab/frame origin, and pass only the resulting host-validated signal. The Python model is a deterministic protocol reference, not a browser security boundary.
### Handshake test result

- Workflow run: [49910346340](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49910346340), exact tested head `5a3cdf30076caf813ef9e83e1ca943b9f6a78ab3`.
- **9 tests passed, 0 failed**, including exclusive expiry at the exact deadline.
- The workflow tests the Python reference state machine only. It does not validate the MV3 service worker, actual browser gesture provenance, or a live renderer.