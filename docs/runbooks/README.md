# Q16 Operator Runbooks — IoT + Desktop

Scope: quota-free, local-first operations for owner-authorized HeavenzFire desktop and IoT devices.
Status: operator documentation; not proof that any device or service is currently installed, connected, or healthy.
Security posture: default-deny egress, least privilege, explicit consent, no telemetry, no cloud dependency for local-safe work.

## Start here
1. Read [the operating model and safety rules](OPERATING_MODEL.md).
2. Select the [desktop runbook](DESKTOP_RUNBOOK.md) or [IoT runbook](IOT_RUNBOOK.md).
3. Use the [troubleshooting guide](TROUBLESHOOTING.md) when a check fails.
4. Complete the [blocker checklist](BLOCKER_CHECKLIST.md) before onboarding or changing a device.
5. Record outcomes using the [evidence naming and handoff standard](EVIDENCE_STANDARD.md).

## Non-negotiable rules
- Operate only devices, networks, accounts, and repositories for which the operator has authority.
- Never put secrets, pairing codes, private keys, bearer tokens, personal health readings, or precise location traces in tickets or evidence.
- Never disable firewall, authentication, TLS, safety interlocks, or consent checks to make a test pass.
- A failed or missing check is UNKNOWN/NOT VERIFIED, never silently ALIVE.
- Keep control and data paths local by default. Exceptional egress requires a documented destination, purpose, owner approval, duration, and rollback.
- Reachability does not prove an actuator is safe. Confirm physical safety and device-specific interlocks.
- Preserve data before repair. Prefer reversible diagnostics over resets or firmware changes.

## Evidence boundary
These runbooks define procedures and acceptance gates. They do not claim that a Windows desktop, Android handset, IoT hub, LoRa gateway, sensor, Ollama model, or network has been tested in this commit. Record actual commands, outputs, timestamps, versions, and limitations for each execution.
