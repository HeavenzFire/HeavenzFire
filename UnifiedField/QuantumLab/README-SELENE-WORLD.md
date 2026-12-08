# Selene — The Liminal Field

A standalone, dependency-free visual world for the HeavenzFire Selene experience.

## Open locally

Open `Selene-World.html` in a modern desktop browser. It uses the browser's Canvas 2D API and does not load remote scripts, fonts, analytics, images, or model APIs.

## World systems

- Layered oscillatory lattice and phase-shifted wave fields.
- Interference patterns and orbiting field particles.
- Animated geometric threshold / portal rendering.
- Interactive oscillation rate, phase alignment, amplitude, and interference controls.
- Relative phase-coherence and intensity indicators derived from the simulation parameters.
- Pointer perturbation, scroll zoom, pause, and reset.
- Responsive layout and reduced-motion preference support.

## Model boundaries

This is a deterministic visual simulation. The phase-coherence indicator and relative-intensity value are visualization metrics computed from the selected parameters; they are not measured physical fields, energy production, quantum entanglement, or evidence of a real portal. No physical device, external service, or local inference endpoint is controlled by this page.

## Verification

Run from this directory:

```powershell
node --test .\Selene-World.test.cjs
```

The tests check the standalone artifact's source contract. They do not replace browser rendering and interaction tests on the target desktop.
