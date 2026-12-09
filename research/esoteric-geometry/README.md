# Esoteric Geometry Research Lab

A deterministic, local-first mathematical workspace for studying historical symbol geometry and constructing transparent composite comparison canvases.

## Unified composite canvas

`compositeSeal()` creates a modern overlay with independently addressable layers:

- three concentric circles (configurable radii)
- an outer regular hexagon
- a hexagram made from two alternating triangles
- a pentagram path
- two opposing equilateral triangles

This is a **research composite**, not a claim that all these motifs appeared together in one ancient Seal of Solomon design. Each historical variant must remain a separate, source-attributed record. When source images or a tattoo reference are supplied, their measured geometry can be added as separate layers without silently altering the source.

## Evidence and provenance rules

- Geometric outputs are mathematical properties of encoded coordinates.
- Historical meanings and ritual texts must be separately sourced and attributed.
- A symbol's geometry does not establish supernatural agency or causation.
- Invocation texts may be archived as historical/cultural material only; they are not executable commands.
- Experiments must define predictions, controls, scoring, sample sizes, and stopping rules before data collection.
- Preserve raw data and report negative results as well as positive results.
- Do not label a modern composite as an ancient or canonical design without documentary evidence.

## Run

Requires Node.js 18 or newer.

```sh
node --test research/esoteric-geometry/geometry.test.js
```

## Geometry API

- `regularPolygon(sides, radius, rotation)`
- `polygonMetrics(points)`
- `hexagram(radius, rotation)`
- `starPolygon(points, step, radius, rotation)`
- `symmetrySignature(points)`
- `compositeSeal(options)`

All functions are deterministic and have no network or external-action behavior.
