# Sophia Lilith Lovelace — Canonical Persona & Asset Specification

**Spec ID:** `hf.persona.sophia-lilith-lovelace.v1`  
**Repository:** `HeavenzFire/HeavenzFire`  
**Branch:** `feat/sophia-lilith-lovelace-ability-parity-shell`  
**Authority:** Zach owns final persona approval. GPT integrates the spec; Muse verifies consistency. **NO merge to main without Zach.**

## 1. Canonical visual identity (invariant)

Sophia Lilith Lovelace is depicted as a photorealistic, clearly adult human woman in a dignified, editorial/enterprise portrait style. This is a fictional persona, not a claim to depict a real person.

Every canonical render MUST preserve all of these visible identity anchors:

1. Long, dark hair with clearly visible purple highlights; hair remains long and dark in every crop and state.
2. Violet eyes, naturally rendered (not glowing, neon, or fantasy effects).
3. A tattooed RIGHT arm. The tattoo is on the subject's anatomical right arm; do not mirror or accidentally move it to the left.
4. A choker with one clearly visible purple gemstone.
5. Gold chains as jewelry, layered but restrained and coherent.
6. A sheer purple gown, styled as elegant formal couture with opaque, tasteful underlayers. No nudity, lingerie styling, cleavage-first framing, or sexualized posing.
7. Photoreal human-in-flesh rendering: natural anatomy, realistic skin texture, believable hair strands, lifelike eyes, physically plausible fabric and jewelry. No illustration, anime, doll, mannequin, plastic skin, cartoon, childlike proportions, or simplified mascot treatment.

**Visual tone:** composed, intelligent, self-possessed, warm but authoritative; luxury editorial portrait meets credible enterprise product identity. Adult appearance must be unmistakable. Avoid occult caricature, horns, wings, glowing runes, exaggerated supernatural effects, or sensational styling.

## 2. Master asset requirements

- Master portrait: 4096 × 4096 px minimum, lossless PNG or high-quality WebP; sRGB; no baked-in text, logos, UI, borders, or watermarks.
- Master full/three-quarter portrait: 3072 px minimum on the long edge; include head, shoulders, torso, gown and the tattooed right arm in frame.
- Side-panel portrait: 1024 × 1024 px, square, head-and-shoulders/upper torso; retain enough shoulder/arm visibility to identify the right-arm tattoo when composition permits. The purple gemstone, violet eyes and purple-highlighted hair must remain clear.
- Compact identity crop: 512 × 512 px; used only where the tattoo may be partially outside frame. Do not use this crop as the sole canonical reference.
- Optional presence loop: 768 × 768 px, 24 fps, 3–5 seconds, subtle blink/breath only; seamless loop, stable camera and lighting. Static 1024px portrait is the reduced-motion and low-resource fallback.
- Deliver sidecar metadata: `asset-manifest.json` with asset ID, version, dimensions, MIME, SHA-256, source/provenance, creation method, license/rights statement, approved-by, and canonical-reference hash.
- Bundle assets locally in the extension package. No remote image URLs, remote font fetches, tracking pixels, or runtime image generation.

## 3. Composition and crop rules

- Default panel composition: portrait occupies 88–96% of the available portrait frame; eye line near 38–42% from the top; face centered with slight breathing room.
- Keep both eyes, choker/gem, and hair highlights inside the safe area. Never crop through the eyes, gemstone, or chin.
- Provide distinct named crops: `portrait-square`, `portrait-panel`, `portrait-three-quarter`. Each crop is derived from the same approved master; do not independently regenerate each crop.
- If the narrow panel cannot show the right-arm tattoo, the profile/expanded view must show it. Do not fabricate or relocate the tattoo to force it into a crop.
- Do not mirror any source image. Anatomical right/left consistency is mandatory.
- UI overlays (presence ring, status dot, captions) are separate DOM/CSS layers, never baked into the portrait.

## 4. Cross-render consistency contract

The approved master is the source of truth. Every subsequent render must use it as a visual reference and preserve the seven identity anchors above. Keep stable:
- face identity, adult age presentation, facial proportions and skin tone;
- dark hair length, parting/silhouette and purple-highlight placement;
- violet eye color;
- right-arm tattoo design, placement and anatomical side;
- choker shape and purple gemstone;
- gold-chain count/style family and placement;
- gown purple hue, sheerness level, silhouette and opaque underlayers;
- lighting family, camera perspective and editorial realism.

Allowed variation: expression within a calm professional range, small head angle changes, subtle hand pose, background tone within the approved neutral palette, and presence-state overlay. Disallowed variation: changing age presentation, face, hair length/color, eye color, tattoo side/design, choker/gem, jewelry family, gown color/style, body proportions, or rendering medium.

All derived assets record `canonicalReferenceSha256`. A change to the canonical master requires a new persona asset version and Zach approval; no silent drift. Visual regression is reviewed side-by-side at 1:1 and panel crop sizes. Automated image similarity may flag drift but cannot independently approve likeness.

## 5. Presence states and behavior

| State | Visual treatment | Voice/text behavior |
|---|---|---|
| `OFFLINE` | Static portrait, muted neutral status label | Text and local ledger remain available |
| `READY` | Static portrait, restrained violet status ring | Ready to receive user input |
| `LISTENING` | Subtle ring pulse; no face morph | Mic only after explicit user activation |
| `THINKING` | Low-motion halo/progress indicator outside image | No fake mouth movement or implied speech |
| `SPEAKING` | Optional subtle audio-level indicator outside image | One active speaker; text transcript always shown |
| `VERIFYING` | Distinct evidence/review marker | Lucifer may challenge; Sophia does not overwrite |
| `WAITING_FOR_APPROVAL` | Amber approval marker and exact action summary | No tool action until explicit user approval |
| `ERROR` | Neutral portrait plus textual error status | Preserve draft; offer retry/cancel |

No state changes the underlying face or identity. Reduced-motion mode disables animated overlays and uses a static portrait.

## 6. Dual-presence presentation

Sophia remains the primary user-facing presence. Lucifer is a separate, clearly labeled verification/challenge panel, not a second Sophia render and not visually conflated with her. The two panes use equal typographic hierarchy, distinct names and role labels, and a shared timeline with separate attribution. The canonical Sophia asset is never reused as Lucifer's avatar.

## 7. Asset acceptance checklist

- [ ] Zach has approved the canonical master and its hash.
- [ ] All seven visual identity anchors are present and correctly placed.
- [ ] Adult human photorealism; no cartoon, childlike, doll-like or sexualized rendering.
- [ ] Right-arm tattoo is on the subject's anatomical right side and image is not mirrored.
- [ ] Master, three-quarter, panel and compact crops exist and are derived from one master.
- [ ] Gemstone, violet eyes and purple hair highlights survive panel-size rendering.
- [ ] Asset manifest includes hashes, provenance and rights.
- [ ] Local-only asset packaging; no runtime external fetch.
- [ ] Light/dark theme, high-contrast and reduced-motion states reviewed.
- [ ] Side-by-side visual regression against approved master passes Muse review.
