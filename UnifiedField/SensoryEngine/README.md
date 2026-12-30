# Azazel Sensory Engine — W4-4

A bounded multimodal sensory-state core for the existing UnifiedField Avatar Body. This extends the existing embodiment/perception architecture; it does not replace it.

## Scope

Seven modalities: vision, hearing/music, touch/pressure, temperature, proprioception, interoception, and vestibular sensing. The core accepts normalized observations from adapters, records provenance/timestamps/units/confidence, rejects malformed or stale input, and emits `heavenzfire.event.v1` events.

## Files

- `sensory-engine.cjs`: dependency-free state/fusion/event core.
- `browser-sensors.js`: opt-in browser camera and microphone adapters. Microphone analysis uses WebAudio RMS windows; no audio recording or network upload.
- `sensory-engine.test.cjs`: Node built-in test suite.

## Run tests

```powershell
node --test .\UnifiedField\SensoryEngine\sensory-engine.test.cjs
node --check .\UnifiedField\SensoryEngine\sensory-engine.cjs
```

Node.js 18+ is recommended.

## Observation contract

```js
engine.observe({
  modality: 'temperature',
  sensorId: 'skin.temp.left',
  value: 32.1,
  unit: 'degC',
  source: 'hardware',
  confidence: 0.95,
  capturedAt: new Date().toISOString(),
  sampleRateHz: 1,
  calibration: 'calibrated',
  consent: 'not_applicable'
});
```

Allowed sources: `hardware`, `browser`, `simulation`, `emulation`, `derived`. Hardware source is a caller assertion, not device attestation. A caller must not label data hardware-originated without independently verified hardware.

## Channel sampling targets

These are initial design targets, not measured device performance:

| Channel | Target | Default max age | Unit convention |
|---|---:|---:|---|
| Vision | 30 Hz | 500 ms | normalized features; pixel/depth units belong in feature metadata |
| Hearing | 50 feature windows/s | 250 ms | normalized features; audio sample rate separately |
| Touch/pressure | 100 Hz | 100 ms | kPa |
| Temperature | 1 Hz | 5000 ms | degC |
| Proprioception | 100 Hz | 100 ms | SI joint angle/velocity/force fields |
| Interoception | 1 Hz | 5000 ms | explicit per-field SI units |
| Vestibular | 100 Hz | 100 ms | m/s2 and rad/s |

Capture and processing timestamps are UTC ISO-8601; monotonic time is separately attached for interval calculations. Latency is computed from capture-to-processing wall-clock timestamps and is clamped nonnegative. Production adapters should additionally synchronize clocks or provide a trusted monotonic capture delta.

## Fusion

`fuse()` performs timestamp freshness gating and produces an auditable summary of available modalities, excluded modalities, observation references, age, and mean confidence. It does not pretend heterogeneous measurements are physically interchangeable and does not infer a biological state from absent sensors. Domain-specific fusion (e.g. Kalman filtering for inertial streams, calibrated visual-inertial tracking, Bayesian audio classification) belongs in tested modality adapters.

## Browser consent and privacy

- Camera and microphone access is requested only when the caller explicitly invokes `requestCamera()` or `requestMicrophone()`; browser permission UI is mandatory.
- The camera adapter returns a local MediaStream; it does not capture, upload, or persist frames.
- The microphone adapter computes local RMS from WebAudio analyser windows; it does not record or transmit raw audio.
- Call each adapter's `stop()` to stop tracks and release resources. Permission revocation at the OS/browser level also stops access.
- Use HTTPS or localhost for browser media APIs.
- Never request camera/microphone automatically at page load. Show a clear purpose and active indicator before invocation.

## Honest status labels

- `unavailable`: no usable observation has arrived.
- `permission_required`: user action/browser permission is needed.
- `denied` / `revoked`: access was declined or withdrawn.
- `available`: valid observation received.
- `stale`: latest observation exceeded the modality freshness window.
- `error`: adapter failed.

The core starts in `emulation` mode with every channel unavailable and camera/microphone permission `not_requested`. Simulation/emulation is never labeled hardware-connected. No physical actuation is enabled.

## Events

Each event has schema `heavenzfire.event.v1`, monotonically increasing sequence, event ID, UTC timestamp, source `azazel.sensory`, type, and bounded data. Event types include `sensory.observation`, `sensory.channel_status`, `sensory.permission`, and `sensory.fusion`.

## Persistence and integration boundary

This implementation maintains bounded in-memory state and event/observation histories. It does not claim durable disk persistence. The existing Avatar Body service remains the body-state authority; integration should pass normalized observations through its perception boundary or a reviewed same-origin proxy. Do not create a second competing body-state store.

## Limitations / next gates

- No real sensor hardware was available to calibrate or benchmark in this branch.
- No semantic vision model, speech recognition, music transcription, biometric device integration, or sensor drivers are included.
- The WebAudio adapter reports local RMS only; it does not claim music understanding.
- Production persistent state needs an explicit retention, encryption, deletion, and consent design before enabling disk writes.
- Deterministic tests and a named independent technical review provide implementation evidence; Zach retains owner approval for consequential release. The legacy Muse persona and Zachary digital mirror are optional advisory inputs, not execution or technical-signoff gates. This branch is not merged to `main`.
