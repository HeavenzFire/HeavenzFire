# Einstein-Inspired Persona Avatar Rig

Owner/credit: Zachary Dakota Hulse.

This is an isolated, data-level rig for the Einstein-inspired AI persona in this project. It does not change any other persona, persona identity, role, policy, or limits.

## Identity and voice boundary

- The avatar's acoustic identity is Zachary Dakota Hulse's own voice only, subject to separate identity verification and revocable consent.
- No Albert Einstein voice recording, voice clone, imitation, or third-party voice model is permitted.
- The persona is an AI persona inspired by Einstein's documented work, not Albert Einstein himself.
- This module does not create, store, or synthesize audio.

## Rig

- 21 body joints: root, pelvis, lower/upper spine, chest, neck, head, bilateral shoulders/elbows/wrists, hips/knees/ankles/toes.
- 32 hand joints: bilateral palms plus three articulated joints for each thumb and each of four fingers.
- 53 total articulated body/hand joints, with per-axis rotation limits and bounded pose updates.
- Open, grip, and point hand poses on both sides.
- Face controls for jaw, lips, cheeks, brows, eyelids, blink, and gaze; bounded expression/speech blendshape weights.
- Neutral pose with a reference center-of-mass origin.
- Movement capability interface labels: walk, turn, reach, gesture, speak, express.

## Honest implementation boundary

The rig is a validated skeletal/pose data model. No Einstein-specific avatar mesh or GLB/VRM surface asset was supplied in this branch. Therefore skin weights, mesh binding, renderer integration, real-time animation, and visual deformation are **not** implemented or verified. The center-of-mass value is a neutral reference origin, not a physics result. Physical actuation remains disabled.

## Test

Run with Node.js 18+:

```sh
node --test UnifiedField/Personas/EinsteinAvatar/einstein-avatar-rig.test.cjs
```
