# IOT-5 — Offline Energy Harvesting Nodes

**Status:** deterministic engineering calculator and policy primitives. Not a hardware driver, calibrated field model, battery-management system, or claim of measured generation.

## Scope

- Thermoelectric (TEG): Carnot ceiling from hot/cold absolute temperatures, then explicit assumed fraction-of-Carnot and power-electronics efficiency.
- Solar PV: irradiance × panel area × module efficiency, with shading, MPPT, and DC-conversion losses separated.
- RF: dBm-to-milliwatts conversion and explicit rectifier/storage efficiencies. Ambient RF is generally a trickle source; do not size a continuous load from an unmeasured RF estimate.
- Battery: usable capacity above a configurable reserve, charge efficiency, runtime, and sleep-runtime estimates.
- Power modes: deterministic critical-sleep / essential-only / balanced / harvest-supported recommendations.
- Metering: monotonic cumulative counters and deltas for harvested, consumed, stored, and exported Wh.

## Thermodynamic and electrical boundaries

For a heat engine operating between reservoirs:

`eta_Carnot = max(0, 1 - T_cold / T_hot)`

Temperatures must be kelvin. Estimated gross electrical output is bounded by heat input × Carnot efficiency × an explicitly assumed fraction-of-Carnot. Actual TEG output depends on module Seebeck coefficient, internal resistance, thermal contact resistance, heat flux, load matching, and temperature-dependent material properties. The calculator is an upper-bound-oriented estimate, not a substitute for a module datasheet or bench measurement.

For PV:

`P_usable = irradiance × area × (1 - shading) × module_efficiency × MPPT_efficiency × DC_efficiency`

For RF, received dBm is converted to mW before applying rectifier and storage efficiency. The RF result is highly site-, frequency-, antenna-, impedance-, and duty-cycle-dependent. Measure with an RF power meter / calibrated receiver; never infer a reliable energy supply from signal bars.

Battery runtime is an estimate, not a BMS safety limit. Respect the battery manufacturer's voltage, current, temperature, chemistry, charge profile, and low-voltage disconnect limits. Use a certified BMS and fusing. Do not connect harvesters directly to cells without suitable charge regulation and protection.

## Privacy and scope

- Pure calculations only: no filesystem, network, telemetry, cloud dependency, background polling, or device discovery.
- No scanning or interaction with third-party RF emitters/devices. RF harvest estimates consume only a user-provided received-power reading.
- Integrators must bind hardware only after explicit local owner commissioning and consent.
- Store meter records locally; no automatic upload is implemented.
- Default-deny egress is an integration requirement; this package opens no sockets.

## API

See exported functions in `energy-harvesting.cjs`: `estimateThermoelectric`, `estimateSolar`, `estimateRf`, `estimateBatteryBudget`, `choosePowerMode`, and `meterDelta`.

All inputs are explicit SI values (watts, watt-hours, kelvin, square metres, W/m², dBm, and fractions). Invalid, negative, or non-finite inputs are rejected.

## Verification

```sh
node --check UnifiedField/EnergyHarvesting/energy-harvesting.cjs
node --test UnifiedField/EnergyHarvesting/energy-harvesting.test.cjs
```

## Hardware validation still required

1. Record exact TEG/PV/RF harvester part numbers and datasheet limits.
2. Measure source power and temperature/irradiance under representative conditions.
3. Measure converter input/output power and standby current with calibrated instruments.
4. Characterize battery usable Wh across temperature, age, and permitted depth of discharge.
5. Verify charge controller, BMS, fusing, thermal cutoff, and brownout behavior on owner-controlled test hardware.
6. Compare measured Wh against the estimates and retain local, redacted evidence.
