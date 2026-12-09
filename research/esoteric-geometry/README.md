# Esoteric Geometry Research Lab

A deterministic, local-first mathematical workspace for studying the geometry of historical symbols. Initial implementation covers regular polygons, hexagrams, polygon metrics, and rotation-invariant symmetry signatures.

## Scope and evidence rules

- Geometric outputs are mathematical properties of the encoded coordinates.
- Historical meanings and ritual texts must be separately sourced and attributed.
- A symbol's geometry does not establish supernatural agency or causation.
- Invocation texts are archived as historical/cultural material only; they are not executable commands.
- Experiments must define predictions, controls, scoring, sample sizes, and stopping rules before data collection.
- Preserve raw data and report negative results as well as positive results.

## Run

Requires Node.js 18 or newer.

```sh
node --test research/esoteric-geometry/geometry.test.js
```

## Initial mathematical model

The regular hexagon is generated from six equally spaced points on a circle. The hexagram consists of two triangles formed by alternating vertices. The engine reports vertex count, perimeter, signed area, absolute area, and a symmetry signature.

## Next research stages

1. Add source-backed symbol records with provenance, date ranges, traditions, and variant notes.
2. Add circle/line intersection and angle calculations.
3. Add null-model comparisons against randomly generated shapes with matched vertex counts and scale.
4. Add blinded experiments only after a specific measurable prediction is preregistered.

No network access, ritual execution, or external system control is included.
