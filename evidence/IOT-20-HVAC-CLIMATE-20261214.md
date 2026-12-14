# IOT-20 HVAC / Climate — Evidence Packet

- Repository: HeavenzFire/HeavenzFire
- Branch: fractal/iot-20-hvac-climate-20261214
- Base: main
- Scope: local-only HVAC decision core, air-quality alerts, bounded occupancy
  setback, fail-closed sensor behavior, synthetic unit tests.
- Hardware actuation: NOT IMPLEMENTED.
- Matter/MQTT transport: NOT IMPLEMENTED; local adapter integration remains.
- Physical sensor/equipment validation: NOT PERFORMED.
- Energy savings: NOT CLAIMED; no calibrated meter baseline is included.
- Cloud/telemetry: no network client in this package; deployment still requires
  independently verified host/firewall egress-deny.

## Verification
```bash
python -m unittest discover -s tests -p 'test_hvac_climate.py' -v
```
A test result is not claimed until the command is run and its output is attached.
GitHub Actions status must be read from the committed workflow run before acceptance.

## Required gates
1. Review the diff and safety boundary.
2. Run unit tests and record exact pass/fail count.
3. Confirm branch head and workflow conclusion.
4. Adversarial review: stale/future/non-finite sensors, malformed policy,
   out-of-range manual targets, and accidental network/actuator coupling.
5. Muse independently verifies evidence.
6. Zach explicitly approves any merge. No merge to main is authorized here.
