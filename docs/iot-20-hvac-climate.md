# IOT-20 — Local HVAC and Climate

## Scope
Local thermostat decision support, indoor-air-quality threshold alerts, bounded
occupancy scheduling, and safety-oriented tests. The package is standard-library
only and performs no network I/O.

## Safety boundary
- Recommendations only; not a certified thermostat, BMS, smoke-control, or life-safety device.
- Never connect output directly to compressors, burners, boilers, heat pumps, or relays.
- Retain independent hardwired high/low limits, freeze protection, compressor
  anti-short-cycle timing, flame safeguards, pressure/flow proving, and emergency shutdown.
- Invalid or stale indoor sensor data returns an unsafe/off recommendation.
- Manual targets are bounded; manual control never bypasses independent interlocks.
- CO2, PM2.5, and VOC thresholds create alerts only. They do not certify air
  quality or automatically operate ventilation. Use certified life-safety detectors,
  including carbon-monoxide detectors, as required.

## Local-only and privacy
No cloud API, telemetry, analytics, remote control, identity tracking, or network
client is included. Integrators must use local authenticated Matter/MQTT gateways
and enforce network egress-deny at host/firewall level. Transport adapters are
outside this initial decision-core change.

## Energy optimization status
Occupied/vacant setpoints provide bounded schedule setback. No savings or carbon
reductions are claimed: those require calibrated runtime and meter data, weather
normalization, and a measured baseline. Never trade safety, freeze protection,
humidity control, ventilation, or equipment limits for energy-price optimization.

## Verification
```bash
python -m unittest discover -s tests -p 'test_hvac_climate.py' -v
```
Tests use synthetic readings and a fixed clock. They do not validate physical
sensors, wiring, equipment compatibility, building-code compliance, or savings.
