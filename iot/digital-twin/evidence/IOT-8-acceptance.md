# IOT-8 Acceptance Evidence

- Repository: `HeavenzFire/HeavenzFire`
- Worker branch: `worker/iot-8-digital-twin-simulation`
- Scope: offline device/home digital-twin model, deterministic pre-actuation simulation, fail-closed policy checks.
- Target boundary: Zach-owned and explicitly ownership-verified assets only.
- Network/hardware access: none; the implementation contains no actuator, transport, discovery, or network client.

## Acceptance matrix

| Requirement | Implementation / test |
|---|---|
| Device/home state representation | `Asset`, `TwinState` |
| Proposed changes are simulated before policy approval | `simulate`, `test_valid_simulation_and_policy_decision` |
| Deterministic simulation digest | canonical SHA-256 digest; `test_simulation_is_deterministic` |
| Zach ownership only | `owner_verified` and exact owner gate; `test_unverified_or_non_zach_owner_denied` |
| Emergency stop | deny interlock; `test_emergency_stop_denies` |
| Stale observations / clock rollback | deny interlocks; stale and identity/clock tests |
| Unknown channels and unsafe bounds | fail-closed simulation; bounds/channel tests |
| Simulation missing, stale, failed, or mismatched | deny interlocks; missing/failed and tampering tests |
| No live actuation | no driver or dispatch function exists |

## Test execution

Run from repository root:

```sh
python -m unittest discover -s iot/digital-twin/tests -v
```

Expected: 9 tests pass using Python's standard library. Tests have not been executed by this evidence document; CI or a local run must attach the actual command output and runtime version before this packet is marked verified.

## Evidence packet naming

Attach raw test output as `evidence/IOT-8-unittest-YYYYMMDDTHHMMSSZ.txt`, plus the tested commit SHA and Python version. Do not write simulated success as a physical-device test result.

## Explicit non-claims

This is a digital-twin policy/simulation core, not a validated physical model, certified safety controller, home-automation integration, or proof of real-world thermal/electrical behavior. Asset-specific physics, sensor calibration, threat modeling, independent safety review, and hardware-in-the-loop validation remain future work. No real device has been contacted or actuated.
