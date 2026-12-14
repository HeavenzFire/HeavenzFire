# IOT-5 Evidence Packet

- Repository: `HeavenzFire/HeavenzFire`
- Branch: `worker/iot-5-energy-harvesting`
- Change type: isolated, pure calculation library + tests + documentation
- Hardware scope: none contacted; no device discovery, radio transmission, or remote target access.
- Network scope: no sockets or outbound requests in implementation.
- Data scope: explicit caller-supplied numeric inputs only; no identifiers, timestamps, location, or telemetry generated.

## Intended validation commands

```sh
node --check UnifiedField/EnergyHarvesting/energy-harvesting.cjs
node --test UnifiedField/EnergyHarvesting/energy-harvesting.test.cjs
```

## Test coverage

- Carnot bound and zero / reversed thermal gradient
- TEG estimate bounded by thermodynamic ceiling
- PV shading and conversion losses
- dBm conversion and RF rectifier/storage loss
- battery reserve and sleep-runtime accounting
- low-state-of-charge load shedding
- monotonic meter counters and reset rejection
- invalid efficiency and negative input rejection

## Evidence status

Source and tests are committed in this worker branch. Hardware calibration, live sensor integration, physical battery safety validation, and production power measurements are explicitly not claimed by this software-only increment.
