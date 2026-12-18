# Steve Jobs Avatar — Rig-Only Install

Author: Zachary Dakota Hulse

Repository: HeavenzFire/HeavenzFire
Branch: research/jobs-avatar-rights-gated-zachary-dakota-hulse

## Scope

This change installs a shared humanoid rig structure for two separate age-state controller instances:
- `steve_jobs.age_state.young`
- `steve_jobs.age_state.mature`

Both use `heavenzfire.steve_jobs.humanoid_rig.v1`. Their pose, face-control, and gesture state are separate mutable objects. No age-state is merged, renamed, or otherwise altered.

## Rig contents

- Axial skeleton: root, pelvis, two spine segments, chest, neck, head.
- Bilateral limbs: clavicles, shoulders, elbows, wrists, hips, knees, ankles, toes.
- Hands: palms, articulated wrists, thumb and four fingers, three segments per digit, open/grip/point control states.
- Face: jaw, lips, cheeks, brows, upper/lower eyelids, gaze, blink, and expression blendshape control channels.
- Per-joint angular limits and a neutral zero-rotation pose.
- Movement action channels: walk, turn, reach, gesture, speak, express.

## Rights and identity locks

This module contains no voice or likeness authorization, no voice model, no Jobs recording, no Jobs audio embedding, and no identity-unlock operation. Existing rights locks remain external and unchanged. The rig cannot grant or infer permission.

## Binding and motion limits

No verified Steve-specific skinned surface mesh, renderer entry point, or measured body-mass data was established during this change. This installs the rig hierarchy and control state; it does not claim vertex-weighted mesh binding, a measured center of mass, inverse kinematics, physics simulation, or rendered animation playback. The neutral pelvis coordinate is a reference origin, not a measured mass centroid.

## Test

```bash
python -m unittest discover -s tests -p test_steve_jobs_avatar_rig.py -v
```
