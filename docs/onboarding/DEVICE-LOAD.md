# Desktop and IoT Load / Migration Procedure

This procedure is for Zach-owned machines, hubs, devices, and origins only. It is a staged checklist, not authorization to contact or operate any device. A device-specific approval is required before live testing or actuation.

## Phase 0 — Scope and authorization

Record before testing:
- Device owner and proof of authorization
- Device identifier (use a non-sensitive inventory alias in evidence)
- Hardware model, firmware version, OS, and network segment
- Exact services, ports, protocols, and origins in scope
- Test window and operator
- Explicitly excluded devices and networks
- Safety hazards, physical interlocks, and emergency stop method
- Backup and rollback owner

If ownership or authorization is unclear, stop. Never scan neighboring networks or contact third-party endpoints to discover devices.

## Phase 1 — Inventory and baseline

- Export a local inventory from the device's supported administrative interface.
- Record current configuration hashes where practical.
- Record storage, memory, CPU, battery/power, and network baseline.
- Identify existing automations and any safety-critical dependencies.
- Preserve a recoverable backup and verify that it can be read.
- Confirm local console recovery is available.

Do not collect unrelated household traffic, personal content, or third-party device identifiers.

## Phase 2 — Isolated dry run

- Create a local digital-twin fixture or mock device matching only required interfaces.
- Test provisioning, configuration migration, event schema, and rollback against the fixture.
- Test network policy with default-deny egress.
- Confirm that blocked DNS/HTTP attempts fail closed and are not silently queued for later external transmission.
- Test offline restart and store-forward behavior using synthetic events.
- Test quota exhaustion and resource pressure with deterministic local fault injection.

No physical actuator commands are sent in this phase.

## Phase 3 — Desktop / hub canary

After separate Zach approval:
- Use one named machine or hub as a canary.
- Back up the current configuration and confirm rollback.
- Install from a locally verified package or signed artifact.
- Keep external egress disabled except for individually approved destinations.
- Start with read-only health checks and synthetic events.
- Measure CPU, memory, disk, queue depth, and power use.
- Confirm service restart, shutdown, and recovery behavior.
- Verify logs remain local and contain no credentials or unnecessary personal data.

Stop on unexpected outbound traffic, unexplained privilege escalation, data loss, thermal/power anomaly, or failed rollback.

## Phase 4 — IoT staged enablement

- Verify device identity and firmware provenance.
- Confirm secure boot/signature verification where supported.
- Segment IoT devices from workstations and guest networks.
- Allow only required local controller-to-device flows.
- Deny device-to-internet egress by default.
- Validate authentication, replay resistance, and message authorization.
- Keep actuators in a non-actuating/test mode until a separate explicit approval.
- Require local operator confirmation for any physical state change.

For Matter/Thread/MQTT or other protocols, test against local brokers/controllers and owned test devices. Do not probe public brokers or third-party infrastructure.

## Phase 5 — Load and saturation tests

Run increasing load levels against local fixtures first:
1. Idle baseline
2. Expected normal load
3. Peak expected load
4. Burst load
5. Resource exhaustion / quota saturation
6. Recovery and replay

Measure latency, throughput, queue growth, dropped/duplicate events, CPU, memory, disk, temperature, and energy. Set explicit ceilings before running. Do not run an unbounded test.

Expected safe behavior at saturation:
- Reject or defer work with a stable error code.
- Bound queues and storage; apply backpressure.
- Preserve ordering and idempotency where required.
- Never silently discard safety-critical events.
- Never retry in a tight loop.
- Do not bypass quotas, rotate credentials, or redirect requests to unapproved services.
- Resume only under an authorized recovery condition.

## Phase 6 — Rollback

Rollback immediately if:
- Safety interlock or emergency stop fails.
- Egress policy is violated.
- Integrity/signature check fails.
- Data corruption, unexplained device reset, or uncontrolled queue growth occurs.
- Performance or thermal limits exceed the preapproved envelope.
- The operator loses local control.

Restore the verified backup, disable the new service, isolate the canary if needed, and confirm baseline operation. Record the rollback and preserve sanitized evidence.

## Acceptance gates

- [ ] Exact device and test window approved by Zach
- [ ] Backup and recovery tested
- [ ] Digital-twin / fixture tests pass
- [ ] Egress default-deny verified
- [ ] No telemetry or unexpected outbound traffic
- [ ] Resource ceilings and saturation behavior pass
- [ ] Safety interlocks and local stop verified
- [ ] Rollback tested and successful
- [ ] Independent verification completed
- [ ] Zach approves any next-stage rollout

No approval here authorizes broad deployment, third-party contact, or changes to devices outside the named scope.
