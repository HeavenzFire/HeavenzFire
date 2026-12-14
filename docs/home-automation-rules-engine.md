# IOT-10 — Local Home Automation Rules Engine

## Scope and trust boundary

This package evaluates local events and state into deterministic **plans**. It does
not connect to devices and does not perform physical actuation. A separate adapter
must be implemented and reviewed before any command can reach a Zach-owned device.
That adapter must independently authenticate device ownership, enforce local
allowlists, re-check interlocks immediately before actuation, and require the
configured human authorization policy.

No cloud service, telemetry endpoint, advertisement, external identity provider,
or outbound network connection is required by this engine. No credentials are
stored in rule or scene documents.

## Rule schema

A rule has a stable \`id\`, integer \`priority\`, event \`trigger\`, optional \`conditions\`,
and one or more \`actions\`. Supported condition operators are \`eq\`, \`ne\`, \`gt\`,
\`gte\`, \`lt\`, \`lte\`, and \`in\`. Rules are ordered by descending priority then stable
rule ID. Missing state keys do not match. Invalid operators fail closed.

Example:

\`\`\`json
{
  "id": "hall-motion-light",
  "enabled": true,
  "priority": 50,
  "trigger": "motion",
  "conditions": [{"key": "quiet_hours", "op": "eq", "value": false}],
  "cooldown_seconds": 30,
  "actions": [{"device_id": "hall-lamp", "command": "turn_on", "value": true}]
}
\`\`\`

Devices and commands are allowlisted at engine construction. \`set_level\` is
bounded to 0–100. Scenes are validated as a whole and blocked atomically if any
interlock is active.

## Safety interlocks

Every plan is blocked when any of these are true: emergency stop; occupancy state
unknown; temperature outside the configured envelope; device offline; or
configuration not trusted. A blocked plan contains no actions. The default
temperature envelope is 5–35 °C and must be replaced with device/manufacturer
limits during deployment; it is not a universal safe range.

Interlocks must be re-evaluated by the physical adapter at the point of actuation.
A previously accepted plan is not a standing authorization. Loss of local
controller, clock uncertainty, invalid signature, stale sensor data, or adapter
restart must fail closed. Provide a physical/manual override and an independent
emergency stop for any life-safety-relevant installation.

## Scenes and schedules

Scene planning is atomic: all actions are either present in the accepted plan or
none are. Schedule evaluation requires timezone-aware local time and supports a
daily \`HH:MM\` trigger. Persist the last-fired local date to avoid duplicate firing
during a repeated daylight-saving hour. A missing schedule tick while offline is
not replayed automatically; replay policy must be explicit and safe for the
specific action.

Sunrise/sunset and calendar/holiday schedules are intentionally not inferred by
this core. Add a trusted local astronomical/calendar provider only after its
location, timezone, and offline behavior are specified.

## Local execution and deployment checklist

- Bind device IDs to a signed local ownership inventory; never discover or control
  arbitrary network devices.
- Keep controller, broker, and device network segments isolated.
- Default-deny outbound egress; permit only explicitly reviewed local protocols.
- Disable cloud relays, remote access, telemetry, analytics, and vendor phone-home.
- Store configuration with restrictive permissions and verify its signature before
  loading.
- Use a monotonic clock for cooldowns in a production adapter; use timezone-aware
  wall time only for calendar schedules.
- Require human approval for initial pairing, scene activation, firmware changes,
  and any high-impact actuator.
- Test emergency stop, stale sensors, power loss, network partition, reboot, and
  rollback before deployment.

## Evidence naming

Store generated test and runtime evidence under:

\`evidence/iot-10/YYYYMMDDTHHMMSSZ/\`

Required files:
- \`manifest.json\`: repository, branch, commit, runner, timestamp, test command,
  test result, and hashes of evidence files.
- \`unit-tests.txt\`: complete test output.
- \`policy-checks.json\`: allowlist, egress-default-deny, and telemetry checks.
- \`device-inventory-redacted.json\`: device IDs and ownership proof references;
  never include secrets, tokens, Wi-Fi keys, or private addresses.
- \`actuation-status.json\`: must state \`physical_actuation_performed: false\`
  for this planning-only implementation.

Do not claim hardware, offline, network-egress, or physical-device tests unless
they were run on the named Zach-owned equipment and the raw evidence is retained.
