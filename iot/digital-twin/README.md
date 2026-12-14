# IOT-8 — Device/Home Digital Twin (simulation-only core)

This package provides a deterministic, offline digital twin for **explicitly enrolled, Zach-owned devices and home assets**. It models desired and observed state, evaluates proposed changes in simulation, and applies fail-closed safety interlocks before a proposal can be marked eligible for a separately governed actuator.

## Safety boundary

- No network, MQTT, radio, browser, filesystem discovery, or hardware-driver code is included.
- The core never actuates hardware. `authorize_proposal` returns a decision record only; it is not an actuator command.
- Unknown ownership, stale observations, unknown device types, out-of-range values, active emergency stop, missing simulation, or simulation mismatch all deny.
- Simulation is deterministic and side-effect-free. No live-device state is inferred from simulated state.
- Integrators must keep the physical actuator adapter in a separate package/process, require fresh re-verification at the point of actuation, and preserve a physical emergency-stop path.

## Layout

- `src/heavenzfire_twin/twin.py`: typed asset/state/proposal records, simulator, interlocks, decision records.
- `tests/test_twin.py`: offline unit and safety regression tests.
- `evidence/IOT-8-acceptance.md`: acceptance scope and evidence checklist.

## Run tests

Python 3.11+; standard library only:

```sh
python -m unittest discover -s iot/digital-twin/tests -v
```

No dependencies are installed and no external service is contacted.

## Minimal example

```python
from heavenzfire_twin.twin import Asset, TwinState, ProposedChange, simulate, authorize_proposal

asset = Asset(
    asset_id="home-thermostat-1",
    owner_id="zach",
    owner_verified=True,
    kind="thermostat",
    limits={"setpoint_c": (16.0, 26.0)},
)
state = TwinState(asset_id=asset.asset_id, observed={"setpoint_c": 20.0}, observed_at=1000)
proposal = ProposedChange(asset_id=asset.asset_id, changes={"setpoint_c": 21.0})
result = simulate(asset, state, proposal, now=1001)
decision = authorize_proposal(asset, state, proposal, result, now=1001, emergency_stop=False)
assert decision.allowed
```

The example's timestamps are logical test values, not wall-clock timestamps. The package deliberately does not provide a method to send the proposal to a device.
