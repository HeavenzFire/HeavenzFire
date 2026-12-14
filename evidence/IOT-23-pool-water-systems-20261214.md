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
| Fail-closed heater logic | Implemented and exercised locally for flow, pump, leak, water level, stale/missing sensor, and heater-fault states. |
| pH and chlorine monitoring | Advisory range checks implemented and exercised; no chemical dosing code or permission. |
| Freeze watcher | Threshold alert and operator-confirmed recommendation implemented and exercised; no automatic actuation. |
| Leak / level protection | Logical inhibit paths implemented and exercised. |
| MQTT / CoAP | Inbound resource/payload validation for both transport labels exercised. No broker or CoAP network stack implemented. |
| Seraphim watcher | Deterministic local wrapper implemented and exercised. |
| Egress default-deny | Empty allowlist behavior exercised; code contains no network client. Independent host firewall validation not performed. |
| Tests | 23 local unit tests passed with Python 3.13.5 (0 failed) on the authoring working copy. |
| Repository read-back | All four committed files fetched successfully; branch comparison reports four commits ahead of main, zero behind. |
| Exact test-artifact identity | Not established: local working-copy Git blob IDs did not match the GitHub read-back blob IDs. Muse must rerun tests from a fresh checkout of this branch before treating the committed snapshot as verified. |
| Hardware | No physical pool, pump, heater, sensor, dosing controller, valve, or IoT device was connected or tested. |
| Enterprise readiness | Not established. Security review, device identity, authenticated transport, deployment hardening, threat modeling, and hardware commissioning remain open. |

## Test command and result

Executed locally:
```sh
python -m unittest discover -s tests -v
```

Observed result:
```
Ran 23 tests in 0.001s
OK
```

Runtime: Python 3.13.5. The run occurred in the isolated working container before
repository publication. GitHub Actions execution is not claimed.

## GitHub read-back blob IDs

- `pool_water/pool_guard.py`: `46f76540be6dbd3db279f7c9f8a90c52c9073cc5`
- `pool_water/tests/test_pool_guard.py`: `97ffb60340e68a8a9363288cb7897da61eb6469f`
- `pool_water/README.md`: `bab5150ac12bbfa6e0acc12e4435b98e4e9c299b`
- `evidence/IOT-23-pool-water-systems-20261214.md` (prior version): `6d30518acc2b5bf6be114bd849d2420c3ad2efb9`

These are GitHub-reported Git blob identifiers, not SHA-256 file digests.

## Handoff gates

- [ ] Muse independently checks out this branch and reruns all tests against the committed files.
- [ ] Muse reviews safety invariants and protocol parsing.
- [ ] Zach confirms all connected assets are Zach-owned and explicitly authorized.
- [ ] Zach approves any future device-specific commissioning.
- [ ] Security review and independent egress-deny verification.
- [ ] Hardware safety validation by qualified personnel.
- [ ] No merge to `main` without required approvals.
