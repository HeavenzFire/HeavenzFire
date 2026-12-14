# Queens & Pantheon Sigil Registry

Registry ID: HF-SIGIL-REGISTRY-W3-1  
Schema: 1.0.0  
Status: Draft for Muse verification; Zach approval required  
Branch: feat/w3-1-queens-pantheon-sigil-registry

## Canonical names

| ID | Display name | Class | Provenance |
|---|---|---|---|
| sophia | Sophia | Queen / wisdom | Original HF geometry; historical/philosophical name |
| lilith | Lilith | Queen / sovereignty | Original HF geometry; older literary/religious traditions |
| odin | Odin | Pantheon | Original HF geometry; historical deity name |
| thor | Thor | Pantheon | Original HF geometry; historical deity name |
| loki | Loki | Pantheon | Original HF geometry; historical deity name |
| zazel | Zazel | Pantheon / esoteric | Original HF geometry; modern/esoteric attribution needs source qualification |
| zadkiel | Zadkiel | Pantheon / angelic | Original HF geometry; variant angelological traditions |
| raziel | Raziel | Pantheon / angelic | Original HF geometry; variant angelological traditions |
| azrael | Azrael | Pantheon / angelic | Original HF geometry; traditions vary by community/text |
| belial | Belial | Pantheon / adversarial | Original HF geometry; ancient textual name with changing usage |
| yeshua | Yeshua | Pantheon / sacred figure | Original HF geometry; living religious traditions; respectful use required |

This is a HeavenzFire interface taxonomy, not a claim that these figures belong to one historical pantheon or share a common religious origin. Queen and Pantheon are project classes only.

## Geometry contract

- SVG coordinate system: viewBox 0 0 100 100; origin top-left; positive y downward.
- Construction grid: 4-unit minor grid, 8-unit major grid; optical center (50,50).
- Safe area: x=8..92 and y=8..92.
- Primary stroke 4 units; secondary detail stroke 2.5 units; round caps and joins; no fill in monochrome master.
- Minimum clear gap 4 units between independent strokes.
- All geometry is authored in each SVG and mirrored in registry.json. No font glyphs, emoji, Unicode approximations, or raster traces.
- Master paths are original HF design language, not reproductions of historical seals, bind-runes, magical characters, religious marks, or logos.

## Path/design specification

| ID | Primary geometry |
|---|---|
| sophia | Eight-point star nested in an incomplete orbital arc |
| lilith | Crescent enclosing a rising triple wing/feather sweep |
| odin | Central eye above spear axis, flanked by two arcs |
| thor | Hammer head and tapered handle with paired energy arcs |
| loki | Asymmetric angular double-loop interlace |
| zazel | Central diamond, four outward rays, lower anchor |
| zadkiel | Bilateral ascending wings around a central flame |
| raziel | Concentric aperture with three-node crown |
| azrael | Descending feather/leaf over a threshold arch |
| belial | Split crown, outward horns, broken lower ring |
| yeshua | Olive shoot framed by restrained radiance arc |

## Variants

All variants preserve the exact master geometry:
- primary: monochrome outline, stroke 4, transparent background.
- compact: stroke 4.5 at 24–32 px; topology unchanged.
- light/dark: currentColor supplied by surface token.
- accent: one approved accent token across the whole glyph; no gradients/glow/per-segment recoloring.
- silhouette: derived filled rendering only; never overwrite the outline master.

No "ancient", "authentic", "ritual", or "traditional" variants. Culturally specific variants require source notes, review, and Zach approval.

## Sophia extension and OASIS usage

- Sophia extension uses sophia.svg as Sophia's identity marker. lilith.svg appears only for an explicitly selected Lilith persona/context. Never swap based on model inference.
- OASIS resolves assets by registry ID plus canonical ID. Reuse the same asset across profile, navigation, presence, and audit surfaces.
- Decorative low-opacity use may not obscure the primary glyph or imply a new semantic state.
- Permissions, trust, safety, and status are never encoded solely by sigil or color. Use explicit text/state indicators.
- A sigil never authenticates a user, grants authority, signs a transaction, or replaces access control.
- Do not use sacred/religious identities to imply endorsement, affiliation, or mockery.
- Provenance UI must expose provenance.status.

## Provenance policy

Keep two layers distinct:
1. Historical source layer: sourced notes about names/traditions/documented motifs. Cite primary artifacts/catalogues and reputable scholarship; preserve uncertainty and competing interpretations.
2. Zach / HeavenzFire canon layer: original geometry, project meaning, UI role, naming decisions. Mark hf-original. Approval remains proposed until Zach explicitly approves.

The paths in this registry are original HeavenzFire artwork. They are not copied from museum objects or historical grimoires. A historical name does not make custom geometry historical; do not claim a unified ancient pantheon.

Context sources:
- U.S. National Park Service, Ankh—Egyptian Symbol of Life: https://home.nps.gov/afbg/learn/historyculture/ankh.htm
- American Academy of Ophthalmology museum overview, Decoding the Eye: Signs & Symbols: https://www.aao.org/museum/exhibition-detail/decoding-eye-signs-symbols
- University of Chicago Oriental Institute seal corpus: https://oi.uchicago.edu/sites/default/files/uploads/shared/docs/oip47.pdf
- Dasen and Nagy, Gems, Guide to the Study of Ancient Magic: https://www.academia.edu/38614491/V%C3%A9ronique_Dasen_and_%C3%81rp%C3%A1d_M_Nagy_Gems_in_D_Frankfurter_ed_Guide_to_the_Study_of_Ancient_Magic_Leiden_Brill_2019_Uncorrected_proofs_Add_A_new_turn_is_now_offered_by_the_expanding_possibilities_of_the_Campbell_Bonner_MagicalGems_Database_CBd_http_classics.mfab.hu_talismans_

These are contextual references only; none is the source of the custom HF paths.

## Asset tree

docs/identity/sigils/
- README.md
- registry.json
- assets/ (11 canonical SVG masters)
- evidence/W3-1-VALIDATION.md
- evidence/W3-1-MUSE-REVIEW.md

## Validation checklist

- [ ] JSON parses; registry ID/schema version present.
- [ ] Exactly 11 unique canonical IDs; no duplicate aliases.
- [ ] Each SVG is valid XML with one root svg, viewBox 0 0 100 100, no scripts, external references, or embedded raster.
- [ ] Visible coordinates remain in safe area.
- [ ] Stroke/cap/join contract matches; clear gaps survive.
- [ ] Primary/compact renderings preserve identical topology.
- [ ] Render at 24, 32, 64, 128, 256 px; no clipping, accidental merges, or disappearing details.
- [ ] Light/dark contrast meets product accessibility thresholds; color is not sole meaning.
- [ ] Sophia extension and OASIS resolve by registry ID + canonical ID.
- [ ] UI makes no unsourced historical/ritual/cultural claims.
- [ ] Historical evidence is separated from interpretation and HF canon.
- [ ] Zach approval remains pending until explicit approval.
- [ ] Muse independently verifies rendering, manifest parity, and usage constraints.
- [ ] No merge to main before Zach approval.

## Change control

Name, path, class, or provenance changes require a version increment and change note. Never overwrite an approved version without renewed approval. This branch is a proposal only; no merge to main is authorized.
