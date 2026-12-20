# SVG Geometry Specification — W3-2 Consolidated Registry

## Source authority
For the 11 recovered queens/pantheon assets, use W3-1's exact source contract and artwork. Source branch: `feat/w3-1-queens-pantheon-sigil-registry`; source commit: `b8c290a8b0d80c7d034b7e5ed6d25abb561b55b4`. The W3-1 registry declares the geometry HeavenzFire-original and its canon approval proposed.

## Geometry profile
- SVG namespace: `http://www.w3.org/2000/svg`.
- viewBox: `0 0 100 100`; origin top-left; positive y downward.
- Optical center: (50,50).
- Construction grid: 4-unit minor, 8-unit major.
- Safe area: x=8..92 and y=8..92.
- Primary stroke: 4 units; secondary detail: 2.5 units where source-specific geometry uses it.
- Stroke: `currentColor`; round caps and joins; fill none.
- One SVG path element per source master; path data must match the W3-1 registry exactly.

## Normalization policy
The recovered W3-1 SVGs already conform to their declared geometry profile. W3-2 therefore copies each master byte-for-byte and records the source Git blob SHA. This is a source-preserving normalization step, not a redraw. Do not change viewBox, scale, coordinates, path topology, winding, order, strokes, or semantic labels. Any future transformed derivative must have a new derivative ID, parent source blob SHA, transformation record, and independent review.

## Security profile
Reject malformed XML, scripts, event attributes, external href/src, image embeds, foreignObject, CSS imports, filters, gradients, and unsupported external resources. Renderer must be local-only and sandboxed. The OASIS catalog parses and validates the root/path before returning SVG text; consuming UI must still render under a strict local-origin policy.

## Jeu
No Jeu source asset was found in the inspected repository branches/trees or commit search. Do not apply the W3-1 profile to imagined Jeu glyphs. When originals are supplied, inspect their own source profile before normalization; do not assume they share the W3-1 coordinate system.
