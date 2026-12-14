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


## Measured GitHub Actions execution

- Workflow: `.github/workflows/w3-2-sigil-validation.yml`
- Successful push run: [49400771528](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49400771528)
- Tested commit: `a74185348d5b87a49a799bae73074fdd9f2260c2`
- Runner: Ubuntu 26.04, Python 3.12.16
- Validator: **PASS** — 11 records, 11 unique IDs, zero aliases, 11/11 source blob matches, SVG XML/geometry/security checks PASS, Jeu record count 0.
- OASIS catalog tests: **5/5 PASS** in 0.004 seconds.
- The first CI attempt exposed a missing `SigilCatalog` package export. The export was added, the event-attribute regex was corrected, and the rerun passed.
- The existing OASIS bridge workflow also passed on the PR branch.

### SHA-256 of the 11 copied SVG masters

| ID | SHA-256 |
|---|---|
| azrael | `8af3c3631449665df11b362d05ea28e53c4194de6faa185d7ab67fa42ebccef1` |
| belial | `9a0c8a5eefb8967e8a59bb33b32846e9e80fe85ac70d5cd14728f0ad4987f1c1` |
| lilith | `fe84c01280e0bdeb775fc4bee8c44777d518b2010b506a8862c085b43422b0dd` |
| loki | `f65bcfb6f792002ffb8f77385769d71066ae312bf9b5bb08d3b4adcd4374c014` |
| odin | `1cf953f2e6edd6c486584e1d9c8c429a264dba6f7ba167be61448d97cf4f9f9b` |
| raziel | `347c066df68f93d715a741e5b06f98628f6a7dc4940b5110d4eddad0299331c2` |
| sophia | `52bb9284409705e74bea9b0f9a684b0ebd8c0af18dd45848694d5558cf078b47` |
| thor | `c50a5be71b639135e6cba1e199d95b17ad9e969cc5d5c8b6df70c5bbccd14514` |
| yeshua | `ebf881577012ede70d310c0170a3ff5ac218b473caa030e6b617a986a44a7be2` |
| zadkiel | `dcb71525cd960b0d4e8dedda4a49ec07af0e50263633bad23acbf115a1568094` |
| zazel | `8dc9606710ab3e3b2c0d84600c0b6d171ba74bb6bfeee9aa29d6a523a557a237` |

Muse visual verification and Zach's explicit canon approval remain outstanding.


## Final-head CI confirmation

- Tested commit: `24daec0bd465e4b96997a96f796da3f6af607bea`
- W3-2 workflow: [run 49400907855](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49400907855) — **SUCCESS**.
- Validator step: **PASS**; 11 records, 11 unique IDs, zero aliases, 11/11 source byte identity, XML/geometry/security PASS.
- OASIS catalog tests: **5/5 PASS**.
- Existing OASIS bridge workflow: [run 49400907979](https://github.com/HeavenzFire/HeavenzFire/actions/runs/49400907979) — **SUCCESS**, 12/12 tests.
- Muse rendering review, Sophia extension UI wiring, Jeu source recovery, and Zach canon approval remain pending.
