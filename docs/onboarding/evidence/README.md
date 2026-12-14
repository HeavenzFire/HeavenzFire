# Q10 Evidence Naming and Packet Format

## Naming convention

Use lowercase ASCII, UTC timestamps, stable task IDs, and no personal names or secrets.

```text
q10_<task-id>_<component>_<check>_<YYYYMMDDTHHMMSSZ>_<status>.<ext>
```

Examples:
- `q10_onboarding_docs_scope_20261214T220000Z_pass.md`
- `q10_desktop_canary_offline_start_20261214T220500Z_pass.txt`
- `q10_iot_fixture_egress_default_deny_20261214T221000Z_pass.json`
- `q10_load_quota_saturation_20261214T221500Z_blocked.md`
- `q10_pr_review_muse_20261214T223000Z_pending.md`

Allowed status suffixes: `pass`, `fail`, `blocked`, `not_run`, `unverified`.

## Packet structure

```text
evidence/
  q10_<task-id>/
    manifest.json
    scope-and-authorization.md
    environment.md
    commands.txt
    test-results/
    offline/
    egress/
    privacy/
    saturation/
    recovery/
    device-safety/
    independent-review/
    owner-decision/
```

Keep sensitive raw evidence in the owner-approved private evidence store. The repository should contain only sanitized artifacts suitable for its visibility level.

## Manifest fields

```json
{
  "schema": "heavenzfire.evidence.v1",
  "task_id": "q10-onboarding",
  "repository": "HeavenzFire/HeavenzFire",
  "branch": "worker/onboarding-q10-20261214",
  "commit": "FULL_COMMIT_SHA",
  "created_at": "2026-12-14T22:00:00Z",
  "scope": {
    "paths": ["docs/onboarding/**"],
    "devices": [],
    "origins": []
  },
  "checks": [
    {
      "id": "docs-scope",
      "status": "pass",
      "command": "manual review",
      "exit_code": 0,
      "artifact": "scope-and-authorization.md"
    }
  ],
  "network": {
    "egress_default_deny": "not_run",
    "telemetry": "not_run",
    "external_targets_contacted": false
  },
  "review": {
    "muse": "pending",
    "zach": "pending"
  }
}
```

Replace placeholders with measured values. Do not fabricate timestamps, command output, hashes, device facts, or test results.

## Evidence integrity

- Record the exact commit SHA and branch for every run.
- Include command, tool version, start/end time, exit code, and relevant output.
- Hash each artifact (for example SHA-256) and list it in the manifest.
- Keep evidence append-only where practical; corrections should be new artifacts that supersede, not silently overwrite, earlier evidence.
- Redact tokens, keys, cookies, personal addresses, Wi-Fi credentials, device serials, and unrelated personal data.
- Never include raw packet captures unless specifically approved and sanitized.
- Store no outbound telemetry; evidence collection remains local unless Zach explicitly approves a specific export.

## Q10 initial documentation evidence

This branch contains the onboarding pack source documents. No device tests, collaborator invitations, access grants, external contacts, or runtime egress tests were performed as part of this documentation-only change. Record those checks as `not_run`, not `pass`.
