# IOT-12 — Energy grid and home power

A local-first, read-only monitoring and planning reference for **Zach-owned devices and installations**. This branch adds telemetry normalization, conservative energy accounting, advisory load-shift planning, heat-reuse estimates, and deterministic tests.

## Safety boundary

- Monitoring and recommendations only. This package has **no device drivers, network clients, cloud calls, credentials, relay control, inverter writes, breaker control, or automatic dispatch**.
- Do not connect to utility meters, inverters, batteries, or home wiring without the owner's explicit authorization and a manufacturer-supported, read-only interface.
- Never open equipment, defeat interlocks, parallel sources, island a grid-tied inverter, modify protection settings, or work on energized conductors.
- Electrical design, interconnection, storage installation, transfer equipment, and HVAC/plumbing integration must be designed/permitted/inspected as applicable by qualified professionals under locally adopted codes and utility requirements.
- Treat telemetry as untrusted input. Missing, invalid, stale, or inconsistent readings are unavailable; they must not be interpreted as zero or as permission to act.
- All scheduling output is advisory. Critical loads and minimum reserve are protected; no output commands equipment.

## Modules

- `energy_grid.models`: validated, vendor-neutral snapshots.
- `energy_grid.monitoring`: power balance, battery energy and reserve calculations.
- `energy_grid.scheduler`: deterministic suggestions for shifting discretionary loads into a supplied surplus window.
- `energy_grid.heat_reuse`: conservative thermal-energy recovery estimates.
- `tests/`: offline unit tests; no hardware required.

## Run

```sh
python -m unittest discover -s energy-grid/tests -v
```

No third-party dependencies are required. The sample input is synthetic and is explicitly labeled as such; it is not a measurement of any installation.
