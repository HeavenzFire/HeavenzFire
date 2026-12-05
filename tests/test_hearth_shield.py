import json
import math
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from hearth_shield.engine import Config, Disturbance, Edge, Node, monte_carlo, simulate

SCENARIO = ROOT / "examples" / "hearth-shield-baseline.json"


def base_config(**overrides):
    raw = {
        "steps": 40, "dt": 0.1, "dx": 1.0, "diffusivity": 0.1,
        "cooling_rate": 0.0, "heat_coupling": 0.0,
        "nodes": [
            {"name": "a", "capacity": 1.0, "initial": 0.8, "supply_rate": 0.0, "demand_rate": 0.0},
            {"name": "b", "capacity": 1.0, "initial": 0.2, "supply_rate": 0.0, "demand_rate": 0.0}
        ],
        "edges": [{"source": 0, "target": 1, "transfer_rate": 0.1}],
        "thermal_initial": [1.0, 0.0],
        "recovery_threshold": 0.95, "recovery_window": 2
    }
    raw.update(overrides)
    return Config.from_dict(raw)


class HearthShieldPhysicsTests(unittest.TestCase):
    def test_resource_exchange_conserves_total_stock_without_sources_or_demand(self):
        config = base_config()
        result = simulate(config)
        initial_total = sum(node.initial for node in config.nodes)
        final_total = sum(result["history"][-1]["stocks"])
        self.assertAlmostEqual(final_total, initial_total, places=12)

    def test_edge_failure_prevents_resource_exchange(self):
        config = base_config(disturbances=[{
            "start_step": 0, "duration": 40, "disabled_edge_indices": [0]
        }])
        result = simulate(config)
        self.assertEqual(result["history"][-1]["stocks"], [0.8, 0.2])

    def test_supply_interruption_reduces_service(self):
        raw = {
            "steps": 30, "dt": 0.1, "nodes": [
                {"name": "a", "capacity": 1, "initial": 0.1, "supply_rate": 0.2, "demand_rate": 0.2},
                {"name": "b", "capacity": 1, "initial": 0.1, "supply_rate": 0.2, "demand_rate": 0.2}
            ], "edges": [], "thermal_initial": [0, 0],
            "disturbances": [{"start_step": 2, "duration": 8, "node_index": 0, "supply_multiplier": 0}]
        }
        metrics = simulate(Config.from_dict(raw))["metrics"]
        self.assertLess(metrics["minimum_service_fraction"], 1.0)

    def test_thermal_diffusion_smooths_gradient_and_conserves_mean_without_sources(self):
        config = base_config(steps=10, diffusivity=0.2, thermal_initial=[1.0, 0.0])
        result = simulate(config)
        final = result["history"][-1]["temperatures"]
        self.assertLess(abs(final[0] - final[1]), 1.0)
        self.assertAlmostEqual(sum(final), 1.0, places=10)

    def test_thermal_pulse_is_applied_at_disturbance_start_only(self):
        config = base_config(steps=4, thermal_initial=[0.0, 0.0], disturbances=[{
            "start_step": 1, "duration": 2, "thermal_pulse": 0.5
        }])
        result = simulate(config)
        self.assertAlmostEqual(result["history"][0]["max_temperature"], 0.0)
        self.assertGreater(result["history"][1]["max_temperature"], 0.0)
        self.assertEqual(result["history"][1]["temperatures"], [0.5, 0.5])
        self.assertLess(result["history"][2]["max_temperature"], result["history"][1]["max_temperature"] + 1e-12)

    def test_node_scoped_thermal_pulse_does_not_heat_other_nodes(self):
        config = base_config(steps=2, thermal_initial=[0.0, 0.0], disturbances=[{
            "start_step": 0, "duration": 1, "node_index": 1, "thermal_pulse": 0.4
        }])
        result = simulate(config)
        self.assertAlmostEqual(result["history"][0]["temperatures"][0], 0.0)
        self.assertAlmostEqual(result["history"][0]["temperatures"][1], 0.4)

    def test_explicit_diffusion_stability_limit_is_enforced(self):
        with self.assertRaisesRegex(ValueError, "unstable explicit diffusion"):
            base_config(dt=6.0, diffusivity=0.1)

    def test_monte_carlo_is_reproducible_for_fixed_seed(self):
        config = base_config(steps=60)
        first = monte_carlo(config, trials=20, seed=1234)
        second = monte_carlo(config, trials=20, seed=1234)
        self.assertEqual(first, second)

    def test_monte_carlo_reports_distribution_and_bounds(self):
        config = base_config(steps=60, nodes=[
            {"name": "a", "capacity": 1.0, "initial": 0.2, "supply_rate": 0.02, "demand_rate": 0.08},
            {"name": "b", "capacity": 1.0, "initial": 0.2, "supply_rate": 0.02, "demand_rate": 0.08}
        ])
        result = monte_carlo(config, trials=25, seed=369)
        self.assertEqual(result["trials"], 25)
        self.assertGreaterEqual(result["resilience_min"], 0.0)
        self.assertLessEqual(result["resilience_max"], 1.0)
        self.assertGreaterEqual(result["resilience_population_stddev"], 0.0)
        self.assertLess(result["resilience_min"], result["resilience_max"])

    def test_registry_declares_engine_and_existing_dependencies(self):
        registry = json.loads((ROOT / "unified-field" / "modules.json").read_text(encoding="utf-8"))
        modules = {item["id"]: item for item in registry["modules"]}
        entry = modules["hearth-shield-physics"]
        self.assertEqual(entry["sourcePath"], "hearth_shield/engine.py")
        self.assertTrue((ROOT / entry["sourcePath"]).is_file())
        self.assertTrue(set(entry["dependencies"]).issubset(modules))

    def test_scenario_cli_instantiates_and_emits_valid_json(self):
        proc = subprocess.run(
            [sys.executable, "-m", "hearth_shield.run", "--scenario", str(SCENARIO),
             "--trials", "12", "--seed", "369"],
            cwd=ROOT, capture_output=True, text=True, check=True, timeout=20
        )
        payload = json.loads(proc.stdout)
        self.assertEqual(payload["schema"], "heavenzfire.hearth-shield.experiment.v1")
        self.assertEqual(payload["deterministic_run"]["steps"], 240)
        self.assertEqual(payload["monte_carlo"]["trials"], 12)

    def test_invalid_node_capacity_and_nonfinite_parameters_rejected(self):
        with self.assertRaises(ValueError):
            base_config(nodes=[
                {"name": "a", "capacity": 0, "initial": 0, "supply_rate": 0, "demand_rate": 0},
                {"name": "b", "capacity": 1, "initial": 0, "supply_rate": 0, "demand_rate": 0}
            ])
        with self.assertRaises(ValueError):
            base_config(diffusivity=float("nan"))

    def test_recovery_is_not_claimed_when_service_never_recovers(self):
        raw = {
            "steps": 20, "dt": 0.1, "nodes": [
                {"name": "a", "capacity": 1, "initial": 0, "supply_rate": 0, "demand_rate": 1},
                {"name": "b", "capacity": 1, "initial": 0, "supply_rate": 0, "demand_rate": 1}
            ], "edges": [], "thermal_initial": [0, 0],
            "disturbances": [{"start_step": 1, "duration": 2, "node_index": 0, "supply_multiplier": 0}]
        }
        self.assertIsNone(simulate(Config.from_dict(raw))["metrics"]["recovery_step"])


if __name__ == "__main__":
    unittest.main()
