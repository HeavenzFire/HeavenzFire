# Azazel Perception + Environment — W4-5

## Status and scope

This change adds the first executable, local-first perception-state contract and a configurable Zach-owned room/workstation scene manifest. It does **not** claim a live camera, screen capture, object-detection model, physical sensor, or finished rendered GLB is deployed. Those are host adapters and hardware/model integrations, deliberately kept outside the privacy-critical core.

## Architecture

```text
Explicit visible consent UI
   ├── camera capture adapter ─┐
   ├── OS/browser screen share ├──> in-process perception adapter
   └── local room sensors ────┘             │
                                            ▼
                                  Observation (metadata)
                                            │
                              EnvironmentState + SpatialMemory
                                   │                 │
                                   ▼                 ▼
                              OASIS local UI     Sophia semantic adapter
```

### Data model and units

- Room coordinates: right-handed Cartesian frame, origin at southwest floor corner; x east, y north, z up; meters.
- Object pose: position in meters; dimensions in meters; confidence in [0,1]. A future rig adapter may add quaternion orientation `(x,y,z,w)` and covariance without changing the stable object identity.
- Environment: illuminance in lux, temperature in degrees Celsius, occupancy as `occupied | unoccupied | unknown`.
- Every observation carries a UTC timestamp and source. Older observations cannot overwrite newer state.
- Spatial memory stores bounded object metadata only. It does not store pixels, video, audio, or screen contents.

### Consent and capture

- Camera and screen are separate scopes; a grant for one cannot authorize the other.
- Consent grants are ephemeral, scope-bound, and expire after at most one hour (default five minutes).
- Denied, missing, wrong-scope, or expired consent prevents the processor from being invoked.
- Host UI must show the active sensor, purpose, capture state, and a one-action stop/revoke control. Hardware indicators should remain visible while capture is active.
- Screen capture must use the browser/OS native picker and permission flow. Never bypass it, scrape unrelated tabs, or capture a third-party origin without the user's explicit selection and authorization.
- Frames are passed only to a caller-supplied in-process processor; this module does not persist, log, serialize, or transmit them. The host must also avoid frame dumps, crash attachments, and model-provider uploads.

### OASIS / Sophia integration

`EnvironmentState.to_oasis_payload()` emits `heavenzfire.azazel.environment.v1`: room ID, monotonic revision, sensor state, object labels/positions/dimensions/confidence, timestamp, and explicit privacy flags. It contains no absolute file paths or raw media. OASIS can render the room and object graph from this payload. Sophia receives only semantic metadata (labels, relations, confidence, and state), never raw camera or screen frames by default. Integrations remain loopback/local-origin only.

### Scene manifest

`assets/azazel/zach-owned-room.scene.json` is a unit-annotated scene graph manifest for a configurable room, workstation, monitors, chair, door, lighting fixture, and camera privacy indicator. A renderer can map nodes to glTF 2.0 meshes/materials. The manifest is not itself a binary GLB and should not be represented as a completed photorealistic render.

## Fractal worker decomposition

- **Quantum / signal micro-mini:** timestamp normalization, sensor sample validation, confidence bounds, no raw-frame persistence.
- **Nano / feature micro-mini:** local feature extraction adapter contract; object label, pose, confidence and uncertainty.
- **Micro / spatial micro-mini:** coordinate transforms, object identity, stale-observation rejection, bounded spatial memory.
- **Cell / room micro-mini:** sensor fusion, occupancy, lux, temperature and scene revision.
- **Macro / integration micro-mini:** OASIS scene rendering and Sophia metadata interpretation behind local-origin boundaries.

All workers use the same schema and consent invariants; they do not receive broader capture privileges by being delegated to another scale.

## Verification

Run from repository root:

```bash
python -m unittest tests.test_azazel_perception -v
python -m unittest discover -s tests -p 'test_*.py' -v
```

Tests cover consent expiry/scope isolation, no processor invocation on denied capture, observation fusion, stale update rejection, bounded memory, physical-value validation, loopback origin policy, and privacy flags in the OASIS payload.

## Remaining integration gates

1. Add a real local vision model adapter and measure accuracy/latency on consented fixtures; report dataset and hardware.
2. Implement browser UI capture using native `getUserMedia` / `getDisplayMedia` permission prompts and visible status, with no server-side frame route.
3. Implement actual GLB generation/rendering from the scene manifest; validate coordinate/unit conversion and accessibility.
4. Wire OASIS and Sophia host adapters and test that no raw media crosses the boundary.
5. Run the test commands in CI and attach the run URL before calling the worker complete.
6. Named independent technical verification and Zach approval remain separate external gates; the digital mirror is advisory-only and cannot sign off. No merge to `main` is authorized by this worker.
