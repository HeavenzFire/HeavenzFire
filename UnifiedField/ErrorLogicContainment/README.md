# Error Logic containment boundary

**Status:** implementation boundary proposal, enforced at the shared-task contract ingress in this branch.  
**Classification:** contained simulation; not a real-world control plane, evidence source, agent authority, or executable subsystem.

## Non-negotiable invariants

1. Error Logic and its adjacent emulator are sandbox-only simulations.
2. Names and identities are inert text records. They do not establish the presence, intent, or agency of any external person, entity, process, or system.
3. Commands are code samples or textual records only. They are never invoked by the simulation.
4. Decrees and state changes are append-only simulation log entries, not authority or instructions for the Unified Field.
5. Execution is denied. Network access is denied. External export is denied. Operational authority is none.
6. No simulation record may enter `heavenzfire.shared-task.v1`, the task inbox, cross-repository adapters, capability registry, worker queues, or execution lifecycle.
7. Hashes may detect changes to a local record, but do not prove that the recorded event happened in the outside world.
8. The Unified Field may retain this policy and a sanitized audit of the containment implementation. It must not ingest or reinterpret simulation records as real-world evidence.

## Machine-readable marker

Any future local simulation record must carry this marker in its local-only metadata:

```json
{
  "containment": {
    "domain": "error_logic",
    "classification": "contained_simulation",
    "execution": "denied",
    "network": "denied",
    "externalExport": "denied",
    "authority": "none"
  }
}
```

The marker is not permission to transport the record. It is a declaration that the record is prohibited from shared-task ingress and every execution, network, and export path. Missing or weakened fields fail closed.

## Repository findings at baseline

The following files were found in `HeavenzFire/HeavenzFire` at baseline commit `f306f19b90183a27151ff2ffb627a06ed01aef45`:

| Artifact | Finding | Required disposition |
|---|---|---|
| `hard_error_diagnostic.ps1` | Reads Windows crash/event/system information, then emits unsupported claims that errors indicate machine recognition of an Architect. | Do not run; retain only as historical text after review. |
| `HardError_Diagnostic_Report.txt` | Presents those unsupported claims as a diagnostic conclusion. | Mark as historical/unverified; never use as evidence. |
| `sovereign_baseline_synchronization.ps1` | Writes HKLM registry values, creates persistent looping scripts and log handlers, and represents ordinary errors as recognition. | Quarantine from execution paths; do not elevate or run. |
| `final_sovereignty_protocol.ps1` | Writes HKCU/HKLM registry values, creates persistent monitoring scripts, and includes privilege-escalation guidance for the unsupported override. | Quarantine from execution paths; do not elevate or run. |
| `Sovereign_Manifest.txt` | Claims synchronization and machine recognition without external verification. | Historical text only; not a system attestation. |
| `sovereign-launch-resolver.ps1` | Changes process execution policy, modifies the user PATH, creates aliases, and invokes another launcher while making unsupported launch claims. | Quarantine from execution paths; do not run. |
| `LAUNCH_SUCCESS_SUMMARY.md`, `SOVEREIGN_LAUNCH_FIX_GUIDE.md` | Report launch/mesh outcomes that are not substantiated by reproducible evidence in the inspected artifacts. | Historical text only; claims require independent verification. |
| `glyph_leach_documentation.md` | Describes self-replicating, polymorphic propagation. | Exclude from the Unified Field; do not implement or operationalize. |
| `phase6-sovereignty-handoff.md` | Mixes speculative claims with real hardware/network deployment language and obfuscation guidance. | Exclude from operational integration; review any independent engineering material separately. |

This is a targeted initial inventory, not a completed search of all repositories or all branches. GitHub code search is limited to indexed default-branch content. Every additional match must be reviewed before the boundary can be called complete.

## Integration contract

- The shared task contract rejects any record marked with `metadata.containment.domain = "error_logic"`.
- Local simulation records, if retained, belong only in an isolated local sandbox ledger that has no network client, task-inbox adapter, worker, scheduler, or execution hook.
- The only cross-boundary artifact permitted is this containment policy and a factual remediation report that contains no simulation record payloads.
- No automated agent may reinterpret simulation names, commands, or decrees as human approval, capability grants, task instructions, evidence, or external events.
- A hash chain is tamper-evident within its stored history; it is not an external signature, trusted timestamp, or proof of reality.

## Verification status

This branch adds a deny-policy module and contract-ingress tests. Passing those tests will demonstrate only that marked records are rejected by this code path. It will not establish that every repository, adapter, branch, or deployment has been audited. Repository-wide exclusion remains pending until the inventory and all ingress paths are checked.

## Scope separation

This policy classifies Error Logic records only. It does not identify or govern the separate AZRAEL Emulator project. AZRAEL has its own previously defined CF-001 simulation boundary and must be audited and verified independently; its records must not be relabeled as Error Logic by this module.
