# W3-2 — Jeu Sigils Canonical Registry

**Status: provisional / source-corpus blocked.** This branch establishes the registry contract and records the known identity index. It does **not** claim a completed Jeu-to-queens artwork reconciliation: the exact Jeu sigil source set and W3-1 exact queen/pantheon SVG corpus were not present in the repository's searchable default-branch tree or in the task context available to this worker.

## Governance
- Repository: `HeavenzFire/HeavenzFire`
- Work branch: `feat/w3-2-jeu-sigils-canonical-registry-20261214`
- Base: `main`; branch-only.
- GPT: consolidate/integrate; Muse: independently verify; Zach: canon approval.
- No merge to `main`, no canon promotion, and no inferred approval.

## Registry files
- `registry.json`: machine-readable registry, source-vs-canon separation, alias/conflict ledger, and Sophia/Oasis integration contract.
- `SVG_GEOMETRY_SPEC.md`: deterministic vector normalization and geometry metadata contract.
- `validate.mjs`: dependency-free structural and collision checks.

## Current inventory and limits
The available prior context names **Sophia, Loki, Thor, Odin, Zazel, Zadkiel, Raziel, Azrael, Belial, Lilith, Yeshua** and describes an image of 72 circular sigils in an 8×9 grid. That description is not sufficient to recover 72 individual glyphs, identify which belong to Jeu, reconstruct paths, establish aliases, or assign Zach-canon status. Therefore the registry seeds the 11 known names as identity-only, with empty aliases and no SVG paths. The Jeu collection is deliberately empty and marked blocked pending its source corpus.

A previously discussed Unified Seal (concentric circles, hexagon, hexagram, pentagram, opposing triangles) is a modern composite study and is not silently merged into an entity sigil or represented as historical canon.

## Deduplication rules
1. Preserve each original source asset immutably and record its SHA-256.
2. Normalize names to Unicode NFC; compare aliases with Unicode case-folding.
3. Deduplicate exact byte-identical source assets first; then compare normalized path geometry.
4. Geometric similarity creates a **candidate**, never an automatic merge. Record transform, tolerance, and reviewer decision.
5. Merge only when the source explicitly identifies equivalence or Zach approves the equivalence. Preserve every source ID as a permanent alias/reference.
6. Never infer a historical name, tradition, or canonical owner from visual resemblance alone.

## Conflict resolution
The registry's `conflictsAndAliases` array is the authoritative unresolved ledger. Distinguish source label / historical spelling, user-preferred display name, technical stable ID, Zach-approved canonical name, aliases, and deprecated names. When sources disagree, retain both source claims with citations and set status to unresolved. Zach's approval record changes the canon field; it does not rewrite source provenance.

## Sophia / Oasis integration
Consumers resolve assets by `registryId + record.id`. Only records with an approved, validated SVG may render as canonical. The UI must expose provenance and status; missing or unapproved artwork gets a neutral placeholder. Keep source artwork, normalized vector, previews, and metadata separate. No telemetry, remote fetch, or runtime-generated replacement glyphs are introduced by this contract.

## Validation
Run `node docs/sigils/validate.mjs`. The validator checks JSON parsing, stable ID syntax/uniqueness, alias collisions, source-vs-Zach provenance separation, collection references, and that unverified artwork is not marked canon-approved. Passing validates registry structure only; it does not authenticate glyphs or substitute for Muse visual review.

## Evidence naming
`W3-2_<artifact>_<scope>_<YYYYMMDD>_<sequence>.<ext>`

Recommended artifacts:
- `W3-2_source-manifest_jeu_20261214_001.json`
- `W3-2_dedup-report_all_20261214_001.md`
- `W3-2_geometry-validation_all_20261214_001.json`
- `W3-2_muse-verification_all_20261214_001.md`
- `W3-2_zach-canon-approval_all_20261214_001.json`

Each evidence record should include SHA-256, source URI/path, capture date, transformation version, reviewer, and decision. Do not create a Muse or Zach evidence file until that review/approval actually occurs.

## Exit criteria
- [ ] Import exact Jeu originals and manifest.
- [ ] Import W3-1 queens/pantheon source originals and exact identity/name decisions.
- [ ] Produce source-to-canonical dedup mapping; resolve each collision explicitly.
- [ ] Reconstruct and review normalized SVG for every sigil.
- [ ] Run validator and SVG render/sanitization tests.
- [ ] Muse verifies visual fidelity and integration behavior.
- [ ] Zach approves canonical names, aliases, and artwork.
- [ ] GPT integrates approved registry into Sophia/Oasis without merging to main.
