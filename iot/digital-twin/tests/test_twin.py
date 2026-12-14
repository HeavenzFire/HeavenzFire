import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from heavenzfire_twin.twin import (  # noqa: E402
    Asset, TwinState, ProposedChange, simulate, authorize_proposal,
)


def fixture():
    asset = Asset(
        asset_id="thermostat-1",
        owner_id="zach",
        owner_verified=True,
        kind="thermostat",
        limits={"setpoint_c": (16.0, 26.0)},
        max_observation_age=30,
    )
    state = TwinState(asset_id=asset.asset_id, observed={"setpoint_c": 20.0}, observed_at=100)
    proposal = ProposedChange(asset_id=asset.asset_id, changes={"setpoint_c": 21.0})
    return asset, state, proposal


class DigitalTwinTests(unittest.TestCase):
    def test_valid_simulation_and_policy_decision(self):
        asset, state, proposal = fixture()
        result = simulate(asset, state, proposal, now=101)
        decision = authorize_proposal(asset, state, proposal, result, now=101, emergency_stop=False)
        self.assertTrue(result.passed)
        self.assertTrue(decision.allowed)
        self.assertEqual(decision.reasons, ())

    def test_simulation_is_deterministic(self):
        asset, state, proposal = fixture()
        self.assertEqual(simulate(asset, state, proposal, now=101),
                         simulate(asset, state, proposal, now=101))

    def test_emergency_stop_denies(self):
        asset, state, proposal = fixture()
        result = simulate(asset, state, proposal, now=101)
        decision = authorize_proposal(asset, state, proposal, result, now=101, emergency_stop=True)
        self.assertFalse(decision.allowed)
        self.assertIn("emergency_stop_active", decision.reasons)

    def test_unverified_or_non_zach_owner_denied(self):
        asset, state, proposal = fixture()
        unverified = Asset(**{**asset.__dict__, "owner_verified": False})
        result = simulate(unverified, state, proposal, now=101)
        self.assertIn("ownership_not_verified",
                      authorize_proposal(unverified, state, proposal, result, now=101,
                                         emergency_stop=False).reasons)
        other_owner = Asset(**{**asset.__dict__, "owner_id": "someone-else"})
        result = simulate(other_owner, state, proposal, now=101)
        self.assertIn("owner_not_authorized",
                      authorize_proposal(other_owner, state, proposal, result, now=101,
                                         emergency_stop=False).reasons)

    def test_stale_state_denied(self):
        asset, state, proposal = fixture()
        result = simulate(asset, state, proposal, now=200)
        decision = authorize_proposal(asset, state, proposal, result, now=200, emergency_stop=False)
        self.assertIn("stale_observation", decision.reasons)

    def test_missing_or_failed_simulation_denied(self):
        asset, state, proposal = fixture()
        self.assertIn("simulation_required",
                      authorize_proposal(asset, state, proposal, None, now=101,
                                         emergency_stop=False).reasons)
        bad = ProposedChange(asset_id=asset.asset_id, changes={"setpoint_c": 99.0})
        result = simulate(asset, state, bad, now=101)
        decision = authorize_proposal(asset, state, bad, result, now=101, emergency_stop=False)
        self.assertIn("simulation_failed", decision.reasons)
        self.assertIn("out_of_bounds:setpoint_c", result.violations)

    def test_unknown_channel_and_asset_kind_fail_closed(self):
        asset, state, _ = fixture()
        proposal = ProposedChange(asset_id=asset.asset_id, changes={"door_lock": 1.0})
        result = simulate(asset, state, proposal, now=101)
        decision = authorize_proposal(asset, state, proposal, result, now=101, emergency_stop=False)
        self.assertIn("unknown_channel:door_lock", result.violations)
        self.assertIn("unsupported_asset_kind", decision.reasons)

    def test_state_version_and_proposal_tampering_denied(self):
        asset, state, proposal = fixture()
        result = simulate(asset, state, proposal, now=101)
        newer_state = TwinState(asset_id=state.asset_id, observed=state.observed,
                                observed_at=state.observed_at, version=state.version + 1)
        self.assertIn("simulation_state_version_mismatch",
                      authorize_proposal(asset, newer_state, proposal, result, now=101,
                                         emergency_stop=False).reasons)
        altered = ProposedChange(asset_id=asset.asset_id, changes={"setpoint_c": 22.0})
        self.assertIn("simulation_proposal_mismatch",
                      authorize_proposal(asset, state, altered, result, now=101,
                                         emergency_stop=False).reasons)

    def test_identity_mismatch_and_clock_rollback_denied(self):
        asset, state, proposal = fixture()
        wrong = ProposedChange(asset_id="other-device", changes={"setpoint_c": 21.0})
        result = simulate(asset, state, wrong, now=99)
        decision = authorize_proposal(asset, state, wrong, result, now=99, emergency_stop=False)
        self.assertIn("asset_identity_mismatch", decision.reasons)
        self.assertIn("clock_before_observation", decision.reasons)


if __name__ == "__main__":
    unittest.main()
