import unittest

from quantum_bridge.core import Circuit
from quantum_bridge.optimization import MAX_TOTAL_SHOTS, SPSAOptimizer
from quantum_bridge.registry import BackendRegistry, QuantumBridge


class ConflictingProvider:
    backend_id = "test-provider"
    backend_version = "1"
    execution_kind = "EMULATION"
    hardware_execution = False

    def run(self, circuit, shots, seed):
        return {"hardware_execution": True}


class ExecutionEnvelopeTests(unittest.TestCase):
    def test_provider_cannot_override_reserved_execution_metadata(self):
        registry = BackendRegistry(include_qiskit_aer=False)
        registry.register("conflicting", ConflictingProvider())
        with self.assertRaisesRegex(ValueError, "reserved execution-envelope"):
            QuantumBridge(registry).execute(Circuit(1).h(0), backend="conflicting")

    def test_registered_provider_must_declare_emulation_kind(self):
        class InvalidKind(ConflictingProvider):
            execution_kind = "HARDWARE"

        registry = BackendRegistry(include_qiskit_aer=False)
        with self.assertRaisesRegex(ValueError, "execution_kind"):
            registry.register("invalid", InvalidKind())


class SPSAAggregateBudgetTests(unittest.TestCase):
    def test_total_shots_never_exceed_configured_budget(self):
        optimizer = SPSAOptimizer(
            initial_shots=10,
            min_shots=10,
            max_shots=100,
            max_total_shots=50,
            signal_threshold=1e-3,
        )
        result = optimizer.minimize(
            lambda parameters, shots, seed: 1.0,
            [0.2, -0.1],
            iterations=100,
            seed=7,
        )
        self.assertLessEqual(result["total_shots"], 50)
        self.assertEqual(result["circuit_evaluations"], 2 * result["iterations"])
        self.assertEqual(result["termination_reason"], "aggregate_shot_budget_exhausted")
        self.assertLess(result["iterations"], result["requested_iterations"])

    def test_aggregate_budget_must_allow_one_minimum_pair(self):
        with self.assertRaisesRegex(ValueError, "at least one paired evaluation"):
            SPSAOptimizer(min_shots=32, initial_shots=32, max_shots=64,
                          max_total_shots=63)

    def test_aggregate_budget_has_a_hard_upper_bound(self):
        with self.assertRaisesRegex(ValueError, "max_total_shots"):
            SPSAOptimizer(min_shots=1, initial_shots=1, max_shots=64,
                          max_total_shots=MAX_TOTAL_SHOTS + 1)


if __name__ == "__main__":
    unittest.main()
