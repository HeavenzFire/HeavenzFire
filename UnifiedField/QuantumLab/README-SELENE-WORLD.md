# Selene — The Liminal Field / Living World

A dependency-free browser world for the HeavenzFire Selene experience. It combines a Canvas field renderer, four navigable environments, browser-local continuity, and an optional loopback connection to the existing Unified Field Avatar Body service.

## Open locally

Open `Selene-World.html` in a modern desktop browser. The visual world uses the Canvas 2D API and loads no remote scripts, fonts, analytics, images, or model APIs. The Digital Brain connection is optional and disabled until the user selects **Connect Local Brain**.

## World systems

- Layered oscillatory lattice and phase-shifted wave fields.
- Interference patterns and orbiting field particles.
- Animated geometric threshold / portal rendering.
- Interactive oscillation rate, phase alignment, amplitude, and interference controls.
- Relative phase-coherence and intensity indicators derived from the simulation parameters.
- Pointer perturbation, scroll zoom, pause, and reset.
- Four navigable environment presets: Liminal Field, Harmonic Observatory, Gyroidal Expanse, and Memory Garden.
- Environment travel updates the active visual treatment and parameter preset.
- Keyboard shortcuts: `1`–`4` travel between environments, `P` pauses/resumes, and `Escape` closes an open visual threshold.
- Local continuity: the current environment and field parameters are restored from browser storage on return.
- A bounded local journey journal stores up to 60 events and displays the latest eight. It can be cleared from the interface.

## Local data and privacy

The world state and journey journal remain in the browser's local storage for the current browser profile. They are not synchronized to a server or shared across devices. When the optional bridge is enabled, scene names and numeric field parameters are sent to the local Avatar Body perception endpoint as structured `system` observations. No camera frames, images, audio, or prompts are sent. Clearing browser site data may erase the local journal. The journal is an event log, not an AI memory system.

## Model boundaries

This is a deterministic visual simulation. The phase-coherence indicator and relative-intensity value are visualization metrics computed from the selected parameters; they are not measured physical fields, energy production, quantum entanglement, or evidence of a real portal. The four environments are visual/parameter presets within the same Canvas renderer, not separate 3D worlds. No physical device, external service, local inference endpoint, avatar body, or agent runtime is controlled by this page.

## Optional Unified Field connection

The existing Digital Brain server exposes a same-origin proxy for the Avatar Body service. The bridge uses these verified routes:

- `GET /api/body/state` — read the current Avatar Body state.
- `POST /api/body/perception` — submit a structured Selene world observation.

The Digital Brain server now serves the world at `http://127.0.0.1:8797/selene` (or `http://localhost:8797/selene`). The Digital Brain server must be running on port `8797`, and the Avatar Body service must be listening on loopback port `8799`. The connection button validates the response schema (`heavenzfire.avatar-body.v1`) before sending observations. A failed request marks the link offline; it does not silently fall back to a remote service.

The current bridge is intentionally one-way for world observations. It does not move the avatar, activate hardware, enable camera or microphone access, invoke an LLM, or claim autonomous cognition. The Avatar Body service reports `mode: simulated` and `physicalActuationEnabled: false`. Movement synchronization is a separate future increment requiring an explicit coordinate mapping and user-controlled action.

## Verification

Run from this directory:

```powershell
node --test .\Selene-World.test.cjs
```

The tests check the standalone artifact's source contract. They do not replace browser rendering and interaction tests on the target desktop.
