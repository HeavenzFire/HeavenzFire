# IOT-13 — Local Vehicle / Telematics

**Status:** reference implementation; synthetic tests only. Physical vehicle/adapter compatibility is not claimed.

## Scope
- Read-only OBD-II Mode 01 PIDs: engine load (04), coolant temperature (05), RPM (0C), speed (0D); Mode 03 DTC reads.
- Strict response validation and a narrow request allowlist. No ECU writes, clear-DTC, actuator tests, flashing, immobilizer, or remote-control surface.
- SQLite event history stored locally. Persistent schema intentionally excludes GPS coordinates, VIN, device identifiers, and user identifiers.
- GPS/location disabled by default; explicit consent required; revocable; accepted fixes remain in caller memory and are not persisted by this package.
- Standard library runtime; pytest only for development tests.

## Safety
Use only on a Zach-owned vehicle with permission. Never connect/disconnect or interact with an OBD adapter while driving; collect data while parked. Do not use this reference implementation for safety-critical diagnosis or as a substitute for a qualified mechanic. Sensor values can be unsupported, stale, spoofed, or vehicle-specific. No vehicle-control commands are issued.

## Tests
```sh
python -m pip install pytest
python -m pytest -q
```
Tests use a deterministic fake adapter; they do not establish physical ELM327/OBD-II compatibility.

## Privacy invariants
- No networking, cloud endpoint, telemetry uploader, advertising, or background location process is implemented.
- Diagnostic persistence accepts an explicit allowlist; coordinates, VINs, and device identifiers are rejected.
- Location consent defaults false and can be revoked. Fixes are returned to the caller only; no persistence/network API exists.

## Adapter contract
An adapter supplies `query(command)`. Production adapters must independently enforce command allowlists, timeouts, rate limits, response-size limits, and disconnect handling. No physical adapter is included.
