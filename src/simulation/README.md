# HeavenzFire Simulation Test Harness

A dependency-free Node.js harness for deterministic scene replay, headless scene execution, screenshot regression, seeded fuzzing and repeat-run flake detection. The harness is deliberately engine-agnostic: it tests a scene only through an explicit adapter and does not claim to validate an engine that has not been connected.

## Requirements

- Node.js 20+
- No third-party runtime dependencies
- A scene adapter implementing `create`, `step` and `snapshot`

## Adapter contract

```js
const adapter = {
  async create({ seed, scenario, rng, fixedDelta }) { return createYourScene(seed); },
  async dispatch(world, event) { world.applyEvent(event.type, event.payload); },
  async step(world, { tick, dt, rng, events }) { world.update(dt); },
  async snapshot(world) { return world.serializeDeterministicState(); },
  async captureScreenshot(world, { tick, width, height }) {
    // Return { width, height, data }, where data is tightly packed RGBA8 bytes.
    return world.renderRgba({ width, height });
  },
  async encodeScreenshot(frame) { /* return PNG bytes */ },
  async dispose(world) { world.dispose(); }
};
```

`dispatch`, `captureScreenshot`, `encodeScreenshot` and `dispose` are optional. Screenshot capture requires `captureScreenshot`; PNG artifact output additionally requires `encodeScreenshot`. Rendering must be headless in the adapter (for example, an offscreen renderer). The core does not silently launch a browser or install a GPU backend.

## Deterministic replay

```js
const { executeRun, replay, detectFlakes } = require('./src/simulation');
const run = await executeRun({ adapter, seed: 0x35, ticks: 1800, fixedDelta: 1 / 60, events: [{ tick: 12, type: 'spawn', payload: { id: 'crate-1' } }] });
const verification = await replay({ adapter, seed: 0x35, ticks: 1800, events });
const flakes = await detectFlakes({ adapter, seed: 0x35, ticks: 1800, repetitions: 8 });
```

Events are normalized and sorted by `(tick, sequence)`; events beyond the requested run length are rejected. State checkpoints are SHA-256 hashes of canonical JSON with sorted object keys. Non-finite numbers and cyclic state are rejected rather than silently normalized.

The adapter owns the scene's deterministic behavior. It must not use wall-clock time, unseeded randomness, nondeterministic iteration order, asynchronous external inputs or GPU readbacks as authoritative state. Fixed-step execution is provided; the harness cannot make a nondeterministic engine deterministic by itself.

## Screenshot visual regression

`compareFrames(reference, actual, options)` accepts `{ width, height, data }` RGBA8 frames. It reports dimension mismatches, changed-pixel ratio, mean absolute channel error, maximum channel error and content hashes. `channelTolerance` ignores channel deltas at or below the threshold; `pixelThreshold` is an additional per-pixel threshold; `maxDifferentPixels` sets the pass budget. The returned `diffRgba` buffer is RGBA8 and can be encoded by the adapter.

GPU output may vary across drivers, shader compilers and hardware. Use pinned render backends, fixed resolution, fixed color space and documented tolerances for CI baselines; do not use a permissive threshold to hide geometry or lighting regressions.

## Seeded fuzzing

`runFuzz({ adapter, seed, scenarios, stepsPerScenario, generateInput, invariants })` derives a stable seed per scenario. On failure it reports the exact scenario seed and invariant so the scenario can be replayed. `generateInput(rng, context)` must use the supplied RNG.

## Flake detection

`detectFlakes` repeats the exact same scenario and seed. It flags differing final hashes, mixed pass/fail outcomes and execution failures. `replay` additionally reports the first divergent checkpoint tick. Timing is diagnostic only and is not part of the deterministic state hash.

## Tests

```sh
node --test src/simulation/test/*.test.cjs
```

## Scope and limitations

- The harness is not a physics engine and does not certify physical correctness.
- Headless scene execution requires a scene adapter; this repository integration does not assume an installed browser, WebGL context or GPU driver.
- Screenshot comparison operates on RGBA8 buffers. PNG encoding/decoding belongs to the adapter so the core stays dependency-free.
- Fuzzing checks supplied invariants; it does not discover semantic invariants automatically.
- A repeatable hash is evidence of repeatability for the exercised scenario, not proof of global determinism.
