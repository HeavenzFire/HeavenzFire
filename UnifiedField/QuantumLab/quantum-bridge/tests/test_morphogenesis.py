import unittest

from quantum_bridge.core import Circuit
from quantum_bridge.morphogenesis import DynamicCircuitMorphogenesis
from quantum_bridge.optimization import SPSAOptimizer


class SPSATests(unittest.TestCase):
    def test_two_evaluations_per_iteration_and_deterministic_seed(self):
        calls = []
        def objective(parameters, shots, seed):
            calls.append((tuple(parameters), shots, seed))
            return sum(value * value for value in parameters)
        optimizer = SPSAOptimizer(initial_shots=64, min_shots=32, max_shots=256)
        first = optimizer.minimize(objective, [0.4, -0.2], iterations=8, seed=91)
        second = optimizer.minimize(lambda p, s, seed: sum(x*x for x in p), [0.4, -0.2], iterations=8, seed=91)
        self.assertEqual(first["parameters"], second["parameters"])
        self.assertEqual(first["circuit_evaluations"], 16)
        self.assertEqual(len(calls), 16)
        self.assertEqual(first["execution_kind"], "EMULATION")
        self.assertFalse(first["hardware_execution"])

    def test_adaptive_shot_budget_increases_for_low_signal(self):
        result = SPSAOptimizer(
            initial_shots=32, min_shots=32, max_shots=256, signal_threshold=1.0
        ).minimize(lambda parameters, shots, seed: 1.0, [0.2], iterations=4, seed=2)
        self.assertEqual(result["shots_per_iteration"], [32, 64, 128, 256])
        self.assertEqual(result["total_shots"], 2 * sum(result["shots_per_iteration"]))

    def test_rejects_invalid_objective_values(self):
        with self.assertRaises(ValueError):
            SPSAOptimizer().minimize(lambda p, s, seed: float("nan"), [1.0], iterations=1)


class MorphogenesisTests(unittest.TestCase):
    def test_search_respects_evaluation_and_operation_budgets(self):
        calls = []
        def objective(circuit, shots, seed):
            calls.append((circuit.to_dict(), shots, seed))
            return sum(abs(op.get("angle", 0.0)) for op in circuit.operations)
        engine = DynamicCircuitMorphogenesis(
            max_operations=8, max_evaluations=7, complexity_penalty=0.01
        )
        result = engine.search(Circuit(2, "seed").ry(0, 0.5), objective,
                               generations=10, shots=64, seed=8)
        self.assertLessEqual(result["circuit_evaluations"], 7)
        self.assertEqual(result["circuit_evaluations"], len(calls))
        self.assertLessEqual(len(result["circuit"]["operations"]), 8)
        self.assertEqual(result["execution_kind"], "EMULATION")

    def test_initial_circuit_must_fit_operation_budget(self):
        engine = DynamicCircuitMorphogenesis(max_operations=1)
        with self.assertRaises(ValueError):
            engine.search(Circuit(1).x(0).z(0), lambda circuit, shots, seed: 0.0)

    def test_parameter_refinement_uses_spsa_budget(self):
        def objective(circuit, shots, seed):
            return sum(op["angle"] ** 2 for op in circuit.operations if "angle" in op)
        engine = DynamicCircuitMorphogenesis()
        optimizer = SPSAOptimizer(initial_shots=32, min_shots=32, max_shots=64)
        result = engine.optimize_parameters(
            Circuit(1, "trainable").ry(0, 0.8), objective,
            optimizer=optimizer, iterations=5, seed=7
        )
        self.assertEqual(result["optimizer"], "SPSA")
        self.assertEqual(result["circuit_evaluations"], 10)
        self.assertEqual(result["parameter_count"], 1)
        self.assertFalse(result["hardware_execution"])

    def test_default_optimizer_uses_requested_initial_shots(self):
        result = DynamicCircuitMorphogenesis().optimize_parameters(
            Circuit(1).ry(0, 0.4),
            lambda circuit, shots, seed: sum(op.get("angle", 0.0) ** 2 for op in circuit.operations),
            iterations=2,
            shots=64,
            seed=3,
        )
        self.assertEqual(result["shots_per_iteration"][0], 64)

    def test_empty_parameter_circuit_is_a_noop(self):
        result = DynamicCircuitMorphogenesis().optimize_parameters(
            Circuit(2).h(0), lambda circuit, shots, seed: 0.0
        )
        self.assertEqual(result["parameter_count"], 0)
        self.assertEqual(result["circuit_evaluations"], 0)


if __name__ == "__main__":
    unittest.main()
