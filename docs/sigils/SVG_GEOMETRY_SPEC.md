# SVG Geometry Specification — Sigil Registry

## 1. Coordinate system and document profile
- SVG 1.1-compatible XML; UTF-8; no scripts, event attributes, foreignObject, external references, embedded raster data, filters, or network-loaded resources.
- Canonical viewBox: `0 0 1000 1000`; center: `(500, 500)`.
- Preserve source aspect ratio. Do not stretch non-square source artwork to fit.
- Use explicit `width="1000"`, `height="1000"`, and `viewBox="0 0 1000 1000"`.
- Geometry is expressed in user units. Store source-to-normalized transform in sidecar metadata.

## 2. Geometry representation
- Prefer explicit `path`, `circle`, `ellipse`, `line`, `polyline`, and `polygon` primitives.
- Preserve original path topology, winding, closure, stroke joins, caps, and layer order.
- Do not convert curves to polylines unless a separately versioned derivative requires it.
- Do not replace source geometry with a mathematically attractive approximation.
- Store deterministic layer order and stable unique semantic layer IDs.
- Record symmetry only when measured from source geometry; never infer intent from apparent symmetry.

## 3. Stroke and rendering
- Default normalized stroke width: 8 units, unless source-specific evidence requires another value.
- Default linecap and linejoin: round; override only to preserve source appearance.
- Fill and stroke colors are metadata-backed presentation values. Preserve original monochrome/inverted treatment in source and define theme variants as derivatives.
- No glow, blur, gradients, texture, or ornamental additions in the canonical master.
- Preview variants must be generated from the master and identified as derivatives.

## 4. Geometry metadata sidecar
Every approved vector carries: `recordId`, `sourceAssetId`, `sourceSha256`, `normalizedSha256`, `viewBox`, `sourceDimensions`, `transformMatrix`, `primitiveCounts`, `pathCount`, `closedPathCount`, `layerOrder`, `strokeWidthUnits`, `fillRule`, `coordinatePrecision`, `normalizerName`, `normalizerVersion`, `createdAt`, `geometryStatus`, `reviewer`, and `reviewDecision`.

Use six decimal places for serialized coordinates unless preserving source precision requires more. Stable serialization sorts attributes and metadata keys, uses LF newlines, and ends with one newline.

## 5. Source fidelity and derivatives
The original source is immutable. Normalized SVG is a traceable derivative. Any cleanup, simplification, colorization, animation, or composite construction receives a new derivative ID and parent hash. A composite (including the previously explored Unified Seal) is not an alias of any constituent sigil.

## 6. Validation and security
Reject malformed XML, duplicate IDs, non-finite coordinates, invalid path data, scripts, event-handler attributes, external href/src, CSS imports, foreignObject, and unsupported namespaces. Enforce size/path-command limits in the renderer. Render in a sandbox with no network access. Validate viewBox bounds and preserve intentional off-canvas geometry only when documented.

## 7. Canon and provenance
Geometry validation proves structural safety and reproducibility, not historical authenticity or canonical ownership. Source provenance and Zach's approval are separate fields. An SVG is canon-approved only when the corresponding Zach approval record identifies its exact normalized SHA-256.
