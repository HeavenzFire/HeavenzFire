# HeavenzFire Creation Studio — Azazel mirror

**Attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire.

A browser-runnable, local-first character study workspace. One shared stylized SVG body rig drives front, profile, and rear views. This is an illustrative 2D rig, not a scan, clinical anatomical model, or photorealistic 3D mesh.

## Run

Open `index.html` in a modern browser. No package install, build step, server, network connection, or external dependency is required.

From the repository root, run:

```sh
node --check programs/azazel-creation-studio/studio-core.js
node --check programs/azazel-creation-studio/studio.js
node --test programs/azazel-creation-studio/tests/studio-core.test.cjs
node --test programs/azazel-life-first-breast-health/tests/core.test.cjs
```

Node's test runner exits nonzero when any test fails.

## Three-dimensional articulated body lane

The 3D lane is a separate Three.js WebGL renderer (`three-body.js`) backed by the vendored Three.js r149 runtime (`vendor/three.min.js`, MIT license). A hierarchical pelvis/spine/chest/neck/head and bilateral shoulder/elbow/wrist/hand and hip/knee/ankle/foot rig drives the rendered meshes. Skin, muscle, bone, and breast-education overlays share those joint transforms and have independent visibility/opacity controls. Procedural walk, wave, bow, reach, and dance actions animate the hierarchy. Pointer gaze can be disabled; drag orbit and wheel zoom operate the camera; mirror mode adds a mirrored second rig. No external asset, runtime download, analytics, or physical actuation is used. The 2D illustration lane remains available independently.

Three.js is Copyright 2010–2023 Three.js Authors, SPDX-License-Identifier: MIT. The full MIT license text is included at `vendor/THREE-LICENSE.txt`.

## Feature map

- **One-body emulate / turnaround:** `studio-core.js` defines the shared body metadata and `studio.js` renders front, side, and rear SVG views from one renderer and shared proportions. This is a consistent illustration rig, not a 3D reconstruction.
- **Anatomy layers:** skin, muscle, bone, and breast overlays are selected independently. Breast anatomy is an educational schematic, not diagnostic or individual anatomy.
- **Outfit layer:** clothing is a separate overlay over the same body; view and layer changes do not create a second body.
- **Mirror view:** horizontal presentation transform; it does not mutate the body model.
- **Collage / magazine:** four-panel layout reuses the same renderer and body definition.
- **Pose controls / autonomous movement:** deterministic pose presets and a user-started idle pose cycle. This animates the illustration only; no sensors, motors, webcam, microphone, or external agent is connected.
- **Breast-health education:** the existing `programs/azazel-life-first-breast-health/` lane is preserved and linked directly. Its clinical content is not duplicated or overwritten.
- **Ternary gate:** `evaluateStudioAction` returns `+1 ALLOW`, `0 ABSTAIN`, or `-1 DENY`. Allowlisted local view/pose/layer/export actions are allowed; export requires a user click; incomplete verification abstains; telemetry, network reporting, upload, payment, and unknown actions are denied.
- **Zero telemetry:** no analytics, trackers, third-party scripts, remote fonts, API calls, or network reporting. The page CSP sets `connect-src 'none'`; the action gate rejects network actions.
- **Local export:** SVG and JSON are generated in-browser and downloaded through a local Blob URL after a user click. There is no upload or remote destination.
- **Attribution:** author attribution appears in module metadata, interface, and documentation.

## Privacy, safety, and limitations

No user input or pose state is transmitted. Export stays in the browser's download flow. Anatomy overlays are simplified educational illustrations, not medical advice. The separate breast-health lane retains its own clinical safety notices and resource gate.

The character reference is an adult woman with long dark hair with purple accents, violet eyes, a tattooed arm, and neutral athletic clothing. This commit contains a stylized SVG approximation; the uploaded turnaround image itself is not embedded.

Movement is visual only. No physical actuation, sensor capture, 3D rigging, or clinical modeling is claimed.
