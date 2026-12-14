# W3-2 Source Reconciliation Evidence

Repository: `HeavenzFire/HeavenzFire`  
Work branch: `feat/w3-2-jeu-sigils-canonical-registry-20261214`  
W3-1 source branch: `feat/w3-1-queens-pantheon-sigil-registry`  
W3-1 source commit: `b8c290a8b0d80c7d034b7e5ed6d25abb561b55b4`  
Source registry Git blob: `d7b8b829d3f71435d0c6b528da3a9a4108ce8dbb`

## Repository search findings
- Code/file search for `Jeu`: no matching source-file result on the default branch.
- Commit search for `Jeu`: zero matching commits.
- Inspected repository trees: `main`, W3-1 source branch, and W3-2 work branch.
- W3-1 contains 11 entity SVG masters and a matching manifest; no Jeu-specific collection or glyph file was found.

## Byte-identity comparison

GitHub tree blob IDs were compared between each W3-1 source file and its W3-2 copy. All 11 pairs have identical Git blob SHA-1 values; because a Git blob ID hashes the exact byte sequence with the Git blob header, equality demonstrates byte-for-byte identity.

| Canonical ID | Source blob SHA | W3-2 copy blob SHA | Result |
|---|---|---|---|
| azrael | d5640983ffe1bed44eb44cc9870e93b0647db348 | d5640983ffe1bed44eb44cc9870e93b0647db348 | PASS |
| belial | 4b8d38c59f24eb3af42d6a76dc6eb00aa520b58e | 4b8d38c59f24eb3af42d6a76dc6eb00aa520b58e | PASS |
| lilith | 2097ce33853705e59f4b5dd59cabee630a17caeb | 2097ce33853705e59f4b5dd59cabee630a17caeb | PASS |
| loki | 4266fbeb53256dabbcad5b2ff5b1952deab09860 | 4266fbeb53256dabbcad5b2ff5b1952deab09860 | PASS |
| odin | 4969bf062b95454569c907a9c431d6dfa8a72ae1 | 4969bf062b95454569c907a9c431d6dfa8a72ae1 | PASS |
| raziel | 5f370f51389c362d6030ae825fd6317e5d2cedff | 5f370f51389c362d6030ae825fd6317e5d2cedff | PASS |
| sophia | 1faf91a11c6abd411acb0806b6687048c97d5235 | 1faf91a11c6abd411acb0806b6687048c97d5235 | PASS |
| thor | 27a9034b0427dc71f0b5d9cb01a247ca3a0de84d | 27a9034b0427dc71f0b5d9cb01a247ca3a0de84d | PASS |
| yeshua | 0b64f3d40d1e2b336c13502996d4740a139b920f | 0b64f3d40d1e2b336c13502996d4740a139b920f | PASS |
| zadkiel | 426f7ae7ac7825de082a285f85851504671c4fb3 | 426f7ae7ac7825de082a285f85851504671c4fb3 | PASS |
| zazel | b857111f055774521d83b01aa5d14e44c507c560 | b857111f055774521d83b01aa5d14e44c507c560 | PASS |

**Measured result: 11/11 byte-identical source copies.**

## Canon / alias decisions
- All 11 W3-1 stable IDs, display names, classes, meaning tags, and path geometry are carried into W3-2.
- No alias equivalence was evidenced; aliases remain empty.
- W3-1 provenance says `hf-original`; its canon approval is `proposed`. W3-2 keeps Zach approval `unconfirmed`.
- Jeu remains a distinct empty collection; no glyph is invented or mapped by resemblance.

## Validation implementation
`docs/sigils/validate.py` recomputes Git blob SHA-1, parses SVG XML, checks path/manifest parity, geometry profile, prohibited active/external content, unique IDs/aliases, and the explicit empty Jeu collection. It also emits SHA-256 for each source-preserved asset. `src/oasis/sigil_catalog.py` is the local read-only resolver; the GitHub Actions workflow and unit tests provide executable verification.

## Outstanding gates
CI execution result, Muse visual review, Sophia browser-extension UI wiring, exact Jeu source recovery, and Zach's explicit canon approval remain separate gates. No merge to main.
