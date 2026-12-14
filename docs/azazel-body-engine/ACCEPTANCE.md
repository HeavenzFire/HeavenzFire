# W4-2 Acceptance Test Matrix

These are required test cases for implementation. This specification branch does not claim these tests have been executed.

| ID | Area | Test | Expected result |
|---|---|---|---|
| AZB-001 | GLTF | Load core GLB in two independent glTF 2.0 validators | Both parse without errors |
| AZB-002 | Scene | Enumerate required anatomical roots | All roots exist; no duplicate stable IDs |
| AZB-003 | Coordinates | Inspect units, handedness, up-axis and transforms | Meters, right-handed, +Y up; finite transforms |
| AZB-004 | Rig | Traverse parent graph | Acyclic hierarchy; canonical joint IDs present |
| AZB-005 | Skinning | Sum vertex weights and inspect influence count | Sum within 1e-4 of 1; <=4 baseline influences |
| AZB-006 | Morphs | Validate target names, weights and values | Unique names; bounded finite weights |
| AZB-007 | Anatomy | Resolve every anatomyId against manifest | 100% resolution; laterality explicit |
| AZB-008 | LOD | Swap L0-L3 packs | anatomyId and state references remain stable |
| AZB-009 | State schema | Validate known-good body-state fixture | Accepted |
| AZB-010 | State schema | Remove unit/source/model/uncertainty from physiology field | Rejected |
| AZB-011 | State semantics | Omit a physiological field | Remains unknown; no zero/default synthesis |
| AZB-012 | State bounds | Submit NaN/Infinity/out-of-range values | Rejected before persistence |
| AZB-013 | Provenance | Add finding without sourceRef | Rejected |
| AZB-014 | Security | Import path traversal, external URI, script payload | Rejected; no network fetch or execution |
| AZB-015 | Resource limits | Import oversized GLB/texture/node count | Rejected with bounded memory |
| AZB-016 | Persistence | Restart service after state update | Identity/state survive; event history consistent |
| AZB-017 | Isolation | Update agent A state and read agent B | No cross-agent leakage |
| AZB-018 | Permissions | Read/write restricted anatomy without consent scope | Denied and audited |
| AZB-019 | Compatibility | Run existing Avatar Body and identity registry suites | No regressions |
| AZB-020 | Performance | Benchmark L1 baseline at 1080p on reference hardware | Report FPS, GPU/CPU/RAM, p50/p95; target 30 FPS |
| AZB-021 | License | Package asset with missing or incompatible license | Build fails |
| AZB-022 | Export | Generate credits and asset manifest | All required attribution and checksums present |

## Evidence bundle required for release

- Validator names, versions, commands and machine-readable results.
- Test command, commit SHA, pass/fail summary and logs with secrets/PII removed.
- Benchmark hardware and settings; raw measurements, not estimated performance.
- Asset manifest, source references, license identifiers and generated attribution.
- Muse verification report identifying findings and severity.
- Zach approval record.
- Explicit statement that no merge to main occurred.
