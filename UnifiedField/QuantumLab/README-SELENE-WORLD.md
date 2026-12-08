# Selene — The Liminal Field / Living World

A standalone, dependency-free visual world for the HeavenzFire Selene experience. This is the first browser-side world layer; it is not yet a connected 3D avatar or a live Unified Field agent session.

## Open locally

Open `Selene-World.html` in a modern desktop browser. It uses the browser's Canvas 2D API and does not load remote scripts, fonts, analytics, images, or model APIs.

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

The world state and journey journal remain in the browser's local storage for the current browser profile. They are not synchronized to a server, sent to a model, or shared across devices. Clearing browser site data may erase them. The journal is an event log, not an AI memory system.

## Model boundaries

This is a deterministic visual simulation. The phase-coherence indicator and relative-intensity value are visualization metrics computed from the selected parameters; they are not measured physical fields, energy production, quantum entanglement, or evidence of a real portal. The four environments are visual/parameter presets within the same Canvas renderer, not separate 3D worlds. No physical device, external service, local inference endpoint, avatar body, or agent runtime is controlled by this page.

## Next integration boundary

The browser world should be integrated with the existing Unified Field services only through an explicit, versioned local bridge contract. The browser-side state/journal implemented here is intentionally local until the service's actual endpoints, authentication boundary, message schema, and failure behavior are verified. Do not infer a connected Digital Brain, avatar, perception pipeline, or agent orchestration from this standalone page.

## Verification

Run from this directory:

```powershell
node --test .\Selene-World.test.cjs
```

The tests check the standalone artifact's source contract. They do not replace browser rendering and interaction tests on the target desktop.
