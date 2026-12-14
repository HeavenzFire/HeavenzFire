# W3-1 Validation Evidence — Measured

**Repository:** HeavenzFire/HeavenzFire  
**Branch:** feat/w3-1-queens-pantheon-sigil-registry  
**Validated commit:** a626d884e8a11fcc1c2e09b1abc701e9546fd7ac  
**Registry:** HF-SIGIL-REGISTRY-W3-1 / 1.0.0  
**Validation date:** 2026-12-14  
**Status:** Automated validation PASS; Muse review and Zach canon approval pending.

## 1. Structural validator

Executed on the ZDH Windows 11 development device and in GitHub Actions:

```
PASS: 11 sigils; manifest/SVG parity and structural policy checks passed
```

Measured: 11 canonical IDs, 11 SVG assets, 11 matching manifest path strings, expected viewBox/stroke/cap/join values, and safe-markup checks.

## 2. Visual render matrix

Executed `python scripts/render_sigils.py artifacts/sigils` using CairoSVG and Pillow.

```
PASS: rendered 11 sigils at 5 sizes in 2 themes (110 PNGs)
PASS: no blank renders, no canvas-edge clipping, foreground tokens applied
```

Sizes: 24, 32, 64, 128, 256 px. Themes: light and dark. Every sigil rendered at every size/theme combination. Each render was checked for non-empty alpha bounds, canvas-edge clearance, and expected foreground token. Light and dark contact sheets were manually inspected; no clipping, blank assets, or theme inversion was observed.

Contact sheets:
- `sigil-contact-sheet-light.png`
- `sigil-contact-sheet-dark.png`

## 3. Consumer integration tests

### Sophia Room (Node.js 24.22.1)

Command: `node --test UnifiedField/SophiaRoom/*.test.cjs`

```
tests 7
pass 7
fail 0
skipped 0
```

Covers the Sophia canonical resolver, snapshot identity metadata, exact SVG master lookup, existing 16-joint rig, evidence ledger integration, rejected mutations, tamper detection, and existing loopback avatar HTTP runtime.

### OASIS bridge (Python 3.12)

Command: `python -m unittest discover -s tests -p 'test_oasis_bridge.py' -v`

```
Ran 12 tests
OK
```

### OASIS sigil catalog (Python 3.12)

Command: `python -m unittest discover -s tests -p 'test_sigil_catalog.py' -v`

```
Ran 4 tests
OK
```

Catalog tests cover canonical record lookup, local SVG retrieval, unknown-ID rejection, and tampered asset mapping rejection. SVG remains outside the raster ingestion pipeline.

## 4. GitHub Actions evidence

- Workflow: W3-1 Sigil registry validation and visual render
- Run: [#7 / 49401260683](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49401260683)
- Conclusion: **success**
- Head SHA: `a626d884e8a11fcc1c2e09b1abc701e9546fd7ac`
- All steps passed: setup, checkout, Python setup, render dependency install, structural validator, 110-image visual matrix, 12 OASIS bridge tests, 4 catalog tests, 7 Sophia Room tests, and artifact upload.
- Render artifact: [w3-1-sigil-render-evidence](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49401260683/artifacts/16814010150)
- Artifact ID: `16814010150`
- Artifact SHA-256: `a91e00d1df70c5340e40ae5699b065cfeffe46452d0dd3bb7935dd426aa0d437`
- Artifact contains 113 files (110 size/theme PNGs, two contact sheets, and render report).

## 5. Earlier CI infrastructure failure

Run #2 failed during GitHub Actions job setup because the artifact action reference was deprecated. No validation steps ran in that attempt. The workflow was updated to a supported v4 artifact action; run #7 completed successfully. This historical setup failure is not counted as a test failure.

## 6. Remaining independent gates

- [ ] Muse independently inspects the render artifact and registry/asset parity.
- [ ] Muse verifies the extension-facing adapter against the actual browser extension package when that package is made available in this repository.
- [ ] Zach explicitly approves the proposed canon, display names, and identity assignments.
- [ ] No merge to main until those gates are satisfied.

## 7. Scope boundary

The Sophia Room/extension-facing adapter and OASIS catalog consumer are implemented and tested. This repository did not expose a separate browser extension application package to install or deploy; therefore no claim is made that an installed browser extension UI is live. OASIS resolves the registry through its local Python API; a full graphical OASIS frontend consumer is not claimed. No merge to main was performed.
