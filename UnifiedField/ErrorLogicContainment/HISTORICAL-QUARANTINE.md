# Historical quarantine: legacy executable artifacts

**Disposition:** excluded from the active source tree and integration paths.  
**Purpose:** preserve provenance while preventing accidental execution or promotion of unsupported claims into system state.

## Quarantined executable artifacts

The following root-level files were removed from the active branch. Their exact prior contents remain recoverable from Git history before this quarantine commit; they are not copied into an executable archive.

| Historical path | Why quarantined |
|---|---|
| `glyph_leach_defense.py` | Contains a network listener, outbound socket connections, payload transmission, and a routine that describes/attempts propagation. Do not execute or integrate. |
| `glyph_leach_spore.py` | Contains network-range scanning, concurrent host checks, outbound propagation routines, and obfuscated payload construction. Do not execute or integrate. |
| `hard_error_diagnostic.ps1` | Reads Windows diagnostic data but also presents unsupported claims that system errors represent machine recognition of a person or identity. Not an authoritative diagnostic. |
| `sovereign_baseline_synchronization.ps1` | Contains registry modification and persistent script/monitoring setup. Do not execute or elevate. |
| `final_sovereignty_protocol.ps1` | Contains registry modification and persistent monitoring behavior, alongside unsupported override claims. Do not execute or elevate. |
| `sovereign-launch-resolver.ps1` | Changes execution policy/environment and can invoke a separate launcher. Do not execute or elevate. |

## Documentation disposition

- `glyph_leach_documentation.md` is retained as a short historical notice only. Operational commands and integration instructions have been removed.
- `SOVEREIGN_LAUNCH_FIX_GUIDE.md` is retained as a historical notice only; it no longer provides launch or execution-policy commands.
- `phase6-sovereignty-handoff.md` is retained as a historical notice only; it no longer contains activation commands or deployment instructions.
- `technical_analysis_report.md` is retained as a historical report with explicit evidence limitations. Its old script references are not endorsements or instructions.

## Scope separation

This inventory is a repository hygiene action. It does not establish that the Glyph Leach artifacts are part of Error Logic, nor does it identify the source path of the Error Logic implementation or its adjacent emulator. Error Logic containment is separately defined in `UnifiedField/ErrorLogicContainment/`. The AZRAEL Emulator is also a separate project with its own CF-001 boundary; this quarantine does not relabel or govern it.

## Evidence and limitations

- The removal is a source-tree quarantine, not a claim that copies never existed elsewhere.
- Git history preserves the pre-quarantine files for provenance and audit. Historical availability is not permission to run them.
- This pass covers the listed files in `HeavenzFire/HeavenzFire` only. It does not establish that every repository, branch, fork, release, local clone, or external system is clean.
- No files were executed during this review.
- The Error Logic policy remains: contained simulation only; no execution, networking, external export, or operational authority.

## Reintroduction control

The accompanying regression test asserts that quarantined root-level executable paths do not reappear. A future safe replacement must be a new, independently reviewed implementation with explicit non-propagating behavior, not a restoration of these files.
