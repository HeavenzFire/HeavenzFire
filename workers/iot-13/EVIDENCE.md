# IOT-13 Evidence Packet

- Repository: `HeavenzFire/HeavenzFire`
- Branch: `worker/iot-13-vehicle-telematics-20261214`
- Base: `main`; branch diverges from main without changing main.
- Scope: local-only, read-only OBD-II parsing/service, local SQLite diagnostics, opt-in ephemeral location consent, adversarial unit tests, branch-scoped GitHub Actions workflow.
- Runtime: Python >=3.10; package runtime uses only the standard library; pytest is a development test dependency.
- Local measured test command: `python -m pytest -q`
- Local measured result: **9 passed, 0 failed** in 0.06s (Python 3.13.5).
- Hosted CI: GitHub Actions run **#7**, run ID `49405866642`, tested commit `370584ec8bb43a843c87e95fe367c7f12c3d4af1`; job conclusion **success**; **9 passed** in 0.04s using Python 3.12.
- CI correction history: initial hosted run exposed an escaped-regex defect (3 failed); corrected and revalidated. A subsequent edge-case expansion added cold coolant (-40°C) support and CAN-headered ECU response handling; hosted run #7 passed all 9 tests.
- Physical hardware: NOT TESTED. No OBD adapter or vehicle was accessed.
- Network/telemetry: implementation contains no network client or upload path; not a substitute for an OS-level egress firewall audit.
- Merge: NOT PERFORMED. Muse verification: PENDING. Zach approval: PENDING.

## Test coverage
- Common OBD-II PIDs: load, coolant temperature (including -40°C), RPM, speed.
- Full-frame mode/PID validation, CAN-headered ECU response, mismatch/error rejection, malformed lengths and hex.
- Mode 03 DTC parsing, positive-response prefix, padding and malformed pairs.
- Service request allowlist denies non-read commands.
- SQLite event persistence rejects location and device/vehicle identifiers.
- Location defaults off, requires explicit grant, validates coordinates, and revokes.
- Non-finite JSON values rejected.

## Limitations
Synthetic fake-adapter tests do not prove ELM327 compatibility, vehicle support, correctness of every ECU response format, roadworthiness, or safety. A physical adapter integration requires separate Zach-owned hardware validation while parked. No ECU write, clear-DTC, actuator, flash, or remote vehicle control feature is provided.
