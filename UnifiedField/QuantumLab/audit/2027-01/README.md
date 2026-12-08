# HeavenzFire Evidence Audit — January 2027

## Scope
This folder contains audit metadata and working records. It is not a declaration of national wrongdoing or proof of any allegation.

## Chain-of-custody rules
- Preserve original source files; analyze copies.
- Record SHA-256, source path, collection time, size, and review status.
- Keep the manifest and its sidecar hash together.
- A hash proves byte-level consistency from the collection point, not authenticity, authorship, or truth.
- Do not place credentials, private keys, access tokens, personal records, or unredacted sensitive logs in the public evidence package.
- Keep public, internal, confidential, and restricted material separated.
- Corrected records must be new entries; never silently rewrite a prior manifest.

## Initial collection
Run New-AuditEvidenceManifest.ps1 in PowerShell 7. The script inventories only GTIE JSON reports, route-audit.jsonl, the GTIE engine, and two test files. It reads and hashes those files; it does not modify or copy source files. Each run creates a new timestamped JSONL manifest and a SHA-256 sidecar.

## Review states
unreviewed, verified, disputed, excluded.

## Finding standard
Every published finding must cite evidence IDs, describe its method, state confidence and limitations, and distinguish observation from interpretation.
