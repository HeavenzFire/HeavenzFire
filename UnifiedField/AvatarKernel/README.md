# Universal Human Avatar Kernel (UHAK-01)

**Attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire  
**Status:** deterministic skeletal-rig foundation; renderer, skinned mesh, anatomical asset and GLB round-trip are not implemented by this module.

## Purpose

Provide one stable, full-body humanoid joint vocabulary that downstream avatar applications can map to their own meshes and renderers. The kernel is identity-agnostic: persona identity, likeness rights, voice permissions and asset ownership remain separate concerns handled by their respective registries and consent boundaries.

## Contract

- Rig: `heavenzfire.humanoid.fullbody.v1`.
- Schema: `heavenzfire.universal-avatar-rig.v1`.
- Pose schema: `heavenzfire.universal-avatar-pose.v1`.
- Coordinate system: right-handed, Y-up, meters.
- Stable joint IDs; parent hierarchy is acyclic and has one `root`.
- Bilateral arm, hand, thumb, four-finger, leg and foot chains.
- Per-joint rotation bounds, finite transforms, positive bounded scale, and full-pose validation.
- `mirrorJointId()` resolves bilateral counterparts without changing central joint IDs.
- No network access, telemetry, cloud dependency, device access, autonomous movement or physical actuation.

## API

```js
const {
  JOINTS,
  createNeutralPose,
  createPose,
  validatePose,
  validateRig,
  createRigManifest
} = require('./avatar-rig.cjs');

const neutral = createNeutralPose();
const raised = createPose([
  { jointId: 'upper_arm_r', rotation: [0, 0, -35] },
  { jointId: 'forearm_r', rotation: [35, 0, 0] }
]);
validatePose(raised);
```

`createPose()` starts from a complete neutral pose and applies the supplied joint overrides. `validatePose()` requires every joint by default; `{ allowPartial: true }` is available only for explicit adapter-boundary validation.

## Tests

From the repository root with Node.js 20 or newer:

```powershell
node --test .\UnifiedField\AvatarKernel\avatar-rig.test.cjs
```

The test suite validates hierarchy integrity, bilateral chains, full-pose coverage, mirroring identifiers, joint limits, malformed values and manifest metadata.

## Not yet implemented

1. A production renderer adapter that instantiates a real 3D scene.
2. Skinned body mesh, verified skin weights, inverse bind matrices and deformation tests.
3. Anatomical layers (skeleton, muscle, connective tissue, organs, skin) with licensed source provenance.
4. Facial blendshape rig and verified eye, jaw and lip controls.
5. glTF/GLB import-export round-trip and independent viewer validation.
6. Motion capture, IK solving, collision-aware locomotion and measured animation quality.

A passing unit test proves only the tested software contract. It does not prove a photorealistic avatar, biologically accurate anatomy, a working renderer, or a physically embodied person.
