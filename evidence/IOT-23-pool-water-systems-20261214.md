# IOT-23 Evidence Record — Pool / Water Systems

- Repository: `HeavenzFire/HeavenzFire`
- Branch: `fractal/iot-23-pool-water-systems-20261214`
- Base branch: `main`
- Date: 2026-12-14
- Scope: software reference implementation and unit tests only.
- Merge: not performed; branch-only handoff for Muse verification and Zach approval.

## Claimed vs measured

| Claim | Evidence / measured state |
|---|---|
| Fail-closed heater logic | Implemented and exercised by unit tests for flow, pump, leak, water level, stale/missing sensor, and heater-fault states. |
| pH and chlorine monitoring | Advisory range checks implemented and tested; no chemical dosing code or permission. |
| Freeze watcher | Threshold alert and operator-confirmed recommendation implemented and tested; no automatic actuation. |
| Leak / level protection | Logical inhibit paths implemented and tested. |
| MQTT / CoAP | Inbound resource/payload validation for both transport labels tested. No broker or CoAP network stack implemented. |
| Seraphim watcher | Deterministic local wrapper implemented and tested. |
| Egress default-deny | Empty allowlist behavior tested; code contains no network client. Independent host firewall validation not performed. |
| Tests | 23 tests executed locally with Python 3.13.5: 23 passed, 0 failed. |
| Hardware | No physical pool, pump, heater, sensor, dosing controller, valve, or IoT device was connected or tested. |
| Enterprise readiness | Not established. Security review, device identity, authenticated transport, deployment hardening, threat modeling, and hardware commissioning remain open. |

## Test command and result

```sh
python -m unittest discover -s tests -v
```

Observed result:
```
Ran 23 tests in 0.001s
OK
```

Runtime: Python 3.13.5. Test execution occurred in the isolated working container
before repository publication. GitHub Actions execution is not claimed here.

## Source hashes from tested local files

- `pool_guard.py`: `57a6b6a70297e547dbbb2975931ab0532e14957fe64b75d841a2e3c3a5b5484d`
- `tests/test_pool_guard.py`: `2adf4bf37de0131547a7744c797aa53701dc795ecfd660d82d8ffa2d4c8e2e7b`

## Handoff gates

- [ ] Muse independently reviews implementation and tests.
- [ ] Zach confirms all connected assets are Zach-owned and explicitly authorized.
- [ ] Zach approves any future device-specific commissioning.
- [ ] Security review and independent egress-deny verification.
- [ ] Hardware safety validation by qualified personnel.
- [ ] No merge to `main` without the required approvals.
