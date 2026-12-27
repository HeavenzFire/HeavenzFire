# IOT-22 — Local Appliance Monitoring and Control

**Repository:** \`HeavenzFire/HeavenzFire\`  
**Worker branch:** \`fractal/iot-22-local-appliances-20261214\`  
**Ownership boundary:** Zach-owned, explicitly enrolled appliances only.

## Scope and architecture

This package is a local policy layer for appliance telemetry and tightly constrained control requests. It is designed to sit beside the existing local Home Bridge and use its \`requestActuation\` approval queue. It does not scan networks, enroll devices automatically, contact vendors/cloud services, or open outbound connections.

- Explicit registry enrollment requires \`owner: "Zach"\`, unique local IDs, and a valid Home Assistant entity ID.
- Monitoring accepts only explicitly allowlisted fields and bounded numeric ranges. Telemetry is labelled fresh/stale; unknown fields are rejected rather than logged or retained.
- Control is deliberately narrow: this worker exposes only a staged \`turn_off\` request for explicitly marked, noncritical devices in the \`entertainment\`, \`decorative\`, or \`noncritical_auxiliary\` categories.
- All staged control requires a reason and the existing Home Bridge human-confirmation step. This package has no direct execution method.
- There is no remote start, \`turn_on\`, cycle start, temperature adjustment, safety-interlock bypass, firmware update, or vendor-cloud control.

## Safety exclusions

Refrigerators, freezers, medical devices, life-safety equipment, cooking appliances, laundry equipment, water-leak protection, and heating-protection equipment are never eligible for power-off through this module. Unknown categories fail closed. A smart plug is not a safety-rated disconnect; do not use it to interrupt compressors, heaters, pumps, medical equipment, or other critical loads.

Stale or missing telemetry must be treated as unknown, not as permission to act. Never automate a safety decision from this advisory monitoring layer. Physical appliance controls and manufacturer safety systems remain authoritative.

## Local integration

1. Install/use the existing local Home Bridge from \`src/home-bridge\`; keep it bound to loopback or a trusted isolated LAN.
2. Create an operator-reviewed registry outside source control. Include only appliances Zach owns and has explicitly enrolled. Do not commit tokens, IP addresses, serial numbers, household names, or telemetry history.
3. Use the adapter to normalize telemetry before displaying it. Keep raw telemetry local and define a short retention policy in the host application.
4. For eligible noncritical devices only, call \`stageSafeOff\`; the Home Bridge approval queue must present the target, requested service, and operator reason for explicit human confirmation.
5. Verify physical behavior on a noncritical test device before any deployment. This repository change does not prove hardware compatibility.

## Tests

From this directory:

\`\`\`sh
npm test
\`\`\`

Tests cover ownership, registry validation, critical-load exclusions, telemetry allowlisting/ranges/freshness, and approval-only actuation. Hardware-in-the-loop and Home Assistant integration tests are separate deployment gates.
