# IOT-20 HVAC / Climate — Evidence Packet

- Repository: HeavenzFire/HeavenzFire
- Branch: fractal/iot-20-hvac-climate-20261214
- Base: main
- Implementation commit tested: 706c43742a0dab9e5fba0929583e010c2b3a4515
- Scope: local-only HVAC decision core, air-quality alerts, bounded occupancy
  setback, fail-closed sensor behavior, synthetic unit tests.
- Hardware actuation: NOT IMPLEMENTED.
- Matter/MQTT transport: NOT IMPLEMENTED; local adapter integration remains.
- Physical sensor/equipment validation: NOT PERFORMED.
- Energy savings: NOT CLAIMED; no calibrated meter baseline is included.
- Cloud/telemetry: no network client in this package; deployment still requires
  independently verified host/firewall egress-deny.

## Measured verification

Command:
```bash
python -m unittest discover -s tests -p 'test_hvac_climate.py' -v
```

GitHub Actions evidence:
- Workflow: IOT-20 HVAC climate tests
- Run ID: 49405883286
- Job: unit-tests
- Runner: Ubuntu 26.04, CPython 3.12.16
- Result: SUCCESS
- Test output: Ran 18 tests in 0.005s; OK
- Test step: completed / success
- Job conclusion: success

The Actions log also shows a non-fatal post-job checkout cleanup warning about
an existing repository submodule path `planetary-mesh-global` lacking a URL in
`.gitmodules`. It occurred after the successful test step and did not change
the workflow conclusion.

Repository comparison at verification time:
- Base main: 66180596f89f7fa2cdbfd37a0504a210920c09c4
- Feature branch: fractal/iot-20-hvac-climate-20261214
- Ahead: 7 commits; behind: 0
- README preserved on feature branch.
- No merge or write to main performed.

## Explicit limitations

- Tests use synthetic sensor readings and a fixed clock.
- No physical sensors, wiring, HVAC equipment, safety relay, building code,
  Matter/MQTT adapter, or real energy savings have been validated.
- The decision core is advisory. It is not a certified thermostat, BMS,
  smoke-control system, or life-safety device.
- Independent hardwired equipment protections and egress-deny deployment
  controls remain mandatory.

## Required acceptance gates

1. Review the diff and safety boundary.
2. Review the 18-test Actions log and the post-job warning noted above.
3. Adversarial review: stale/future/non-finite sensors, malformed policy,
   out-of-range manual targets, and accidental network/actuator coupling.
4. Muse independently verifies evidence.
5. Zach explicitly approves any merge. No merge to main is authorized here.
