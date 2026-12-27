# Q16 Operating Model and Safety Rules

## Status vocabulary
| State | Meaning | Operator action |
|---|---|---|
| READY | All required checks passed for the stated scope and timestamp | Proceed within approved scope |
| DEGRADED | Core function works but noncritical checks failed | Restrict scope; investigate |
| OFFLINE | Configured endpoint/device confirmed unreachable | Use local-safe mode; preserve queue |
| NOT_CONFIGURED | Component or pairing intentionally absent | Do not treat as connected |
| UNKNOWN | Evidence missing, stale, contradictory, or timed out | Stop dependent actions; collect evidence |
| BLOCKED | Safety, consent, authorization, integrity, or resource gate failed | Do not proceed |

An HTTP health response establishes endpoint liveness only. It does not establish identity, authorization, data freshness, sensor accuracy, actuator safety, or end-to-end readiness.

## Operating principles
1. Local-first: functions that do not require a network remain available offline.
2. No telemetry: no analytics, tracking beacons, crash uploads, or automatic diagnostics uploads. Logs remain local and operator-controlled.
3. Default-deny egress: deny outbound traffic unless a narrowly scoped allow rule is documented and approved. DNS allowlisting alone is not complete egress control.
4. Least privilege: use non-admin runtime identities where supported. Elevate only for a named maintenance step.
5. Consent and minimization: collect only necessary fields. Wearables, health, camera, microphone, and location require explicit owner consent and local handling.
6. Fail-safe actuation: stale data, lost communications, invalid configuration, or controller restart must enter the device-specific safe state. Confirm manufacturer guidance; do not invent a universal safe state.
7. Resource bounds: set disk, memory, CPU, queue, and retry limits. Stop admission before storage exhaustion. Never bypass quota or resource controls.
8. Reproducibility: every change has a before-state, change record, validation, and rollback path.

## Change control
Before a change, record device alias (non-identifying), owner authorization, purpose, current version/config hash, expected impact, maintenance window, checkpoint, and rollback.
After a change, verify service state, local access, egress policy, permissions, data continuity, interlocks, and relevant tests. Reboot, reset, firmware update, pairing reset, or firewall change requires explicit owner approval.

## Incident severity
- SEV-1: unsafe actuation, suspected compromise, secret exposure, uncontrolled egress, or risk to people/property. Stop affected automation, isolate safely, preserve evidence, notify owner.
- SEV-2: core service loss, data integrity uncertainty, repeated disconnects, or backup/restore failure. Freeze risky changes and recover from verified checkpoint.
- SEV-3: isolated sensor, dashboard, or noncritical feature fault with safe manual fallback. Track and repair.
- SEV-4: documentation, cosmetic, or low-impact issue. Schedule normally.

## Stop conditions
Stop and mark BLOCKED if identity/ownership is unclear, consent is absent, an interlock is bypassed, secrets appear in logs, unexpected outbound traffic is observed, data integrity is uncertain, disk is critically low, or the requested action exceeds authorization.
