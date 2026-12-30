# W3-2 — Jeu / Queens-Pantheon Sigil Consolidation

**Status: partial completion; Jeu source still missing; Zach canon and independent review pending.**

## Repository and governance
- Repository: `HeavenzFire/HeavenzFire`
- Work branch: `feat/w3-2-jeu-sigils-canonical-registry-20261214`
- W3-1 source branch: `feat/w3-1-queens-pantheon-sigil-registry`
- W3-1 source commit: `b8c290a8b0d80c7d034b7e5ed6d25abb561b55b4`
- PR: #342 (draft; branch-only)
- GPT integrates; a named independent reviewer verifies; Zach approves canon. No merge to `main`.

## Source recovery result
The W3-1 branch contains the exact source registry at `docs/identity/sigils/registry.json`, eleven original SVG masters at `docs/identity/sigils/assets/`, a source README, and the W3-1 validator. This W3-2 branch copies the eleven SVG masters byte-for-byte to `docs/sigils/assets/`; the source geometry is retained without redrawing or geometric mutation.

Recovered IDs: `sophia`, `lilith`, `odin`, `thor`, `loki`, `zazel`, `zadkiel`, `raziel`, `azrael`, `belial`, `yeshua`.

The W3-1 README says these are original HeavenzFire paths and that historical name/tradition references do not establish historical geometry. Its canon approval field is `proposed`, not approved. The Git commit is unsigned; commit authorship is provenance metadata, not a Zach canon approval. All eleven source approvals remain proposed and Zach-canon status remains unconfirmed.

## Jeu search / reconciliation
Repository code search for `Jeu` returned no matching source file; commit search returned no matching commit; the inspected main, W3-1, and W3-2 trees contain no Jeu artwork collection. The Jeu collection therefore remains empty and explicitly blocked. No missing Jeu artwork is reconstructed or inferred from the 11 W3-1 symbols.

No alias equivalences are asserted. Stable IDs and display names match the W3-1 source registry. Similarity alone never authorizes deduplication.

## Geometry / normalization
W3-1 source contract is authoritative for these masters: SVG viewBox `0 0 100 100`, 4-unit primary stroke, round caps/joins, no fill, optical center (50,50), 4-unit minor / 8-unit major grid, and 8..92 safe area. The SVGs are copied byte-identically because they already use the declared source profile. No 1000×1000 rescaling, redrawing, or path simplification is applied.

## OASIS integration
`src/oasis/sigil_catalog.py` provides a read-only local resolver for the consolidated registry. It exposes `list()`, `get(canonical_id)`, and `read_svg(canonical_id)`; validates paths and SVG structure; and performs no network access or writes. `src/oasis/__init__.py` exports the catalog. Tests cover resolution, unknown IDs, and path/symlink rejection.

The repository's Sophia browser-extension UI consumer was not located in the inspected tree. OASIS resolver integration is implemented; extension-side UI wiring is not claimed complete.

## Validation
Run:
```sh
python docs/sigils/validate.py
python -m unittest discover -s tests -p 'test_sigil_catalog.py' -v
```
The latest W3-2 validation completed successfully on commit `24daec0bd465e4b96997a96f796da3f6af607bea` (run [49400907855](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49400907855)): validator PASS, 11/11 source blob matches, SVG XML/geometry/security PASS, and OASIS catalog tests 5/5 PASS. The OASIS bridge suite also passed 12/12 tests (run [49400907979](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49400907979)). SHA-256 hashes are recorded in `evidence/W3-2-source-reconciliation.md`. Visual rendering review is still pending.

## Governance exit gates
- [x] Recover and preserve all W3-1 source SVGs.
- [x] Reconcile 11 names, IDs, classes, and source geometry from W3-1 registry.
- [x] Record Jeu as a separate unresolved source collection.
- [x] Implement OASIS read-only resolver and tests.
- [ ] Locate and import exact Jeu originals.
- [ ] Independent visual/render review and integration verification.
- [ ] Zach explicitly approves names, aliases, and exact artwork hashes.
- [ ] No merge to main until the above gates are complete.
