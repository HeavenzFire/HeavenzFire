# W3-0 integration with existing AvatarBody and SophiaRoom

This document records the integration boundary after inspecting the existing `UnifiedField/AvatarBody` and `UnifiedField/SophiaRoom` implementations on `main`.

## Existing baseline (preserve)

- `AvatarBody/avatar-body.cjs` provides bounded virtual position/orientation, structured observation intake, bounded event history and explicit hardware status. Its mode is `simulated`; physical actuation is disabled.
- `AvatarBody/avatar-body-server.cjs` exposes loopback HTTP endpoints. It does not acquire webcam/microphone data.
- `SophiaRoom/avatar-rig.cjs` provides a deterministic 16-joint pose model with joint limits and idle/greet clips. It is a pose data model, not a GLTF skinning renderer.
- `SophiaRoom/sophia-room.cjs` composes body + rig + append-only evidence ledger.
- Existing G3 workflows and tests remain authoritative for those contracts.

## W3-0 additions

- `sovereign-avatar/contracts.mjs`: strict agent gesture and sensor validation.
- `sovereign-avatar/runtime.mjs`: injected Three.js/GLTFLoader adapter, isolated actor mixers, manifest-checked skeleton/morph targets, gesture clip execution, expression morph targets, derived proprioception sampling, emergency stop and cleanup.
- `sovereign-avatar/webcam-controller.mjs`: explicit user-gesture webcam acquisition, no audio, no recording/storage/upload, immediate track shutdown.
- `sovereign-avatar/schemas/heavenzfire.event.v1.schema.json`: bounded event envelope and explicit consent states.

The new renderer is a separate adapter until a host-owned room application injects Three.js, GLTFLoader, a rig manifest, target resolver and (where needed) IK solver. No CDN import or hidden dependency is introduced. Existing simulated pose endpoints must not be described as GLTF bone control.

## Required host composition

1. Load the owner-controlled room's Three.js and GLTFLoader dependencies from a locally vendored/pinned build.
2. Instantiate one runtime and load `sophia` and `lucifer` with separate, versioned rig manifests.
3. Map the existing Sophia Room's approved identity and event/evidence boundaries into the host composition; do not silently bypass its ledger.
4. Supply an explicit semantic target resolver and a bounded IK adapter. If either is unavailable, target-dependent gestures fail closed.
5. Wire the webcam controller to a visible opt-in button; keep its video element local to the room.
6. Adapt runtime events into the existing event/evidence bus only after schema validation; preserve trace IDs and actor identity.
7. Add integration tests for GLB fixtures, simultaneous actors, camera revocation, renderer teardown, and event-ledger verification.

## Known gaps (do not claim complete)

- No approved Sophia or Lucifer GLB is committed by this change.
- No Three.js distribution, GLTFLoader build, IK solver, actual room HTML/CSS, or local asset server is bundled here.
- No production event-bus adapter connects the new envelope to the existing ledger/server.
- No actual webcam hardware test or renderer benchmark has been run.
- The 16-joint legacy rig is not automatically upgraded to a complete hand/finger rig; the GLB manifest must validate the richer skeleton independently.
