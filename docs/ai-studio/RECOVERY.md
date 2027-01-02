# AI Studio recovery

GitHub is one copy of the control plane, not the only backup of model weights or creative assets.

## Recovery set

1. Repository commit and workflow JSON.
2. Model inventory manifest with source, revision, license, size and SHA-256.
3. Local model files copied to an independent storage failure domain.
4. Runtime versions and custom-node revision inventory.
5. A tested minimal workflow and a known-good output hash.
6. Restore instructions and measured restore-test record.

## Redundancy rules

- C: and D: on the same physical SSD count as one failure domain.
- A GitHub repository does not back up local model binaries unless separately stored there; large weights should use a dedicated artifact/object store or user-controlled external media.
- Keep at least three copies, on at least two different media, with at least one copy offline or otherwise independently controlled.
- Verify each copy by SHA-256; periodically perform a real restore into a clean directory.
- Keep encryption keys separate from encrypted archives and prove key recovery without exposing keys in Git or chat.
- Never delete the source copy merely because an archive was created. Deletion requires a verified restore and separate approval.

## Status vocabulary

Use `NOT RUN`, `PASS`, `FAIL`, and `BLOCKED`. An uploaded archive or green documentation check is not proof of a successful restore.
