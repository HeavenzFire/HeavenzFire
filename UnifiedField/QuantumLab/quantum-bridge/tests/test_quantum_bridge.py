import copy
import unittest

from quantum_bridge import (
    BackendRegistry, Circuit, QuantumBridge, bell_state_circuit,
    ghz_state_circuit, simulate_statevector, verify_bell_state,
)
from quantum_bridge.core import BackendRegistry as CoreBackendRegistry, QuantumBridge as CoreQuantumBridge, sha256_json


class QuantumBridgeTests(unittest.TestCase):
    def test_bell_state_amplitudes_and_normalization(self):
        state = simulate_statevector(bell_state_circuit())
        self.assertAlmostEqual(sum(abs(a) ** 2 for a in state), 1.0)
        self.assertAlmostEqual(abs(state[0]), 2 ** -0.5)
        self.assertAlmostEqual(abs(state[3]), 2 ** -0.5)
        self.assertAlmostEqual(abs(state[1]), 0.0)
        self.assertAlmostEqual(abs(state[2]), 0.0)

    def test_bell_experiment_10000_shots(self):
        result = QuantumBridge().execute(bell_state_circuit(), shots=10_000, seed=144)
        self.assertEqual(sum(result["counts"].values()), 10_000)
        self.assertEqual(set(result["counts"]), {"00", "11"})
        self.assertTrue(verify_bell_state(result)["passed"])
        self.assertFalse(result["hardware_execution"])
        self.assertEqual(result["execution_kind"], "EMULATION")

    def test_fixed_seed_reproducibility_and_hash(self):
        bridge = QuantumBridge()
        a = bridge.execute(bell_state_circuit(), shots=500, seed=369)
        b = bridge.execute(bell_state_circuit(), shots=500, seed=369)
        self.assertEqual(a["counts"], b["counts"])
        self.assertEqual(a["artifact_sha256"], b["artifact_sha256"])
        unsigned = {key: value for key, value in a.items() if key != "artifact_sha256"}
        self.assertEqual(a["artifact_sha256"], sha256_json(unsigned))

    def test_four_qubit_ghz_state(self):
        state = simulate_statevector(ghz_state_circuit(4))
        self.assertAlmostEqual(abs(state[0]), 2 ** -0.5)
        self.assertAlmostEqual(abs(state[15]), 2 ** -0.5)
        self.assertAlmostEqual(sum(abs(a) ** 2 for a in state), 1.0)

    def test_invalid_qubits_and_self_control_rejected(self):
        with self.assertRaises(ValueError):
            Circuit(2).h(2)
        with self.assertRaises(ValueError):
            Circuit(2).cx(1, 1)

    def test_mutated_qubit_count_and_raw_operations_are_revalidated(self):
        circuit = Circuit(2)
        circuit.num_qubits = 13
        with self.assertRaises(ValueError):
            simulate_statevector(circuit)
        invalid = Circuit(2)
        invalid.operations.append({"gate": "CX", "control": 0, "target": 2})
        with self.assertRaises(ValueError):
            simulate_statevector(invalid)
        invalid = Circuit(2)
        invalid.operations.append({"gate": "H", "target": 0, "extra": True})
        with self.assertRaises(ValueError):
            simulate_statevector(invalid)

    def test_boolean_and_nonfinite_rotation_angles_are_rejected(self):
        for angle in (True, float("nan"), float("inf")):
            with self.assertRaises(ValueError):
                Circuit(1).rx(0, angle)

    def test_operation_budget_is_enforced(self):
        circuit = Circuit(1)
        circuit.operations = [{"gate": "X", "target": 0}] * 257
        with self.assertRaises(ValueError):
            simulate_statevector(circuit)

    def test_probabilities_preserve_small_nonzero_values(self):
        circuit = Circuit(1).ry(0, 1e-4)
        result = QuantumBridge().execute(circuit, shots=10, seed=1)
        self.assertGreater(result["probabilities"]["1"], 0.0)
        self.assertLess(result["probabilities"]["1"], 1e-8)

    def test_bell_verifier_rejects_unnormalized_state_and_loose_tolerance(self):
        result = QuantumBridge().execute(bell_state_circuit(), shots=100, seed=4)
        invalid = copy.deepcopy(result)
        invalid["statevector"][1]["real"] = 0.5
        with self.assertRaises(ValueError):
            verify_bell_state(invalid)
        with self.assertRaises(ValueError):
            verify_bell_state(result, tolerance=0.5)

    def test_execution_uses_a_validated_circuit_snapshot(self):
        class MutatingProvider:
            backend_id = "test-provider"
            backend_version = "1"
            execution_kind = "EMULATION"
            hardware_execution = False
            def run(self, circuit, shots, seed):
                circuit.operations.clear()
                return {"shots": shots, "seed": seed, "counts": {"00": shots}}
        registry = BackendRegistry(include_qiskit_aer=False)
        registry.register("mutator", MutatingProvider())
        circuit = bell_state_circuit()
        result = QuantumBridge(registry).execute(circuit, backend="mutator", shots=5, seed=1)
        self.assertEqual(result["circuit"], bell_state_circuit().to_dict())
        self.assertEqual(len(circuit.operations), 2)

    def test_shot_limits_fail_closed(self):
        with self.assertRaises(ValueError):
            QuantumBridge().execute(bell_state_circuit(), shots=0)
        with self.assertRaises(ValueError):
            QuantumBridge().execute(bell_state_circuit(), shots=1_000_001)

    def test_hardware_not_claimed_or_fallback(self):
        bridge = QuantumBridge()
        self.assertFalse(bridge.health()["hardware_ready"])
        hardware = next(b for b in bridge.health()["backends"] if b["hardware"])
        self.assertFalse(hardware["available"])
        with self.assertRaises(ValueError):
            bridge.execute(bell_state_circuit(), backend="quantum-hardware")

    def test_serialization_does_not_mutate_circuit(self):
        circuit = bell_state_circuit()
        before = copy.deepcopy(circuit.operations)
        circuit.to_dict()
        self.assertEqual(circuit.operations, before)

    def test_core_module_reexports_the_canonical_registry(self):
        self.assertIs(CoreBackendRegistry, BackendRegistry)
        self.assertIs(CoreQuantumBridge, QuantumBridge)

    def test_registry_can_register_and_select_providers(self):
        registry = BackendRegistry(include_qiskit_aer=False)
        statevector = registry.get("statevector-emulator")
        self.assertEqual(statevector.backend_id, "heavenzfire.statevector-emulator")
        with self.assertRaises(ValueError):
            registry.get("unknown-provider")

    def test_qiskit_aer_is_registered_as_distinct_simulator(self):
        bridge = QuantumBridge()
        aer = next((item for item in bridge.health()["backends"] if item["name"] == "qiskit-aer"), None)
        if aer is None or not aer["available"]:
            self.skipTest("Optional Qiskit Aer runtime is not available in this Python environment")
        self.assertEqual(aer["backend_id"], "qiskit-aer:aer_simulator")
        self.assertFalse(aer["hardware"])
        self.assertFalse(bridge.health()["hardware_ready"])

    def test_qiskit_aer_executes_same_canonical_bell_circuit(self):
        bridge = QuantumBridge()
        aer = next((item for item in bridge.health()["backends"] if item["name"] == "qiskit-aer"), None)
        if aer is None or not aer["available"]:
            self.skipTest("Optional Qiskit Aer runtime is not available in this Python environment")
        result = bridge.execute(bell_state_circuit(), backend="qiskit-aer", shots=4096, seed=144)
        self.assertEqual(result["backend_id"], "qiskit-aer:aer_simulator")
        self.assertEqual(result["execution_kind"], "EMULATION")
        self.assertFalse(result["hardware_execution"])
        self.assertEqual(sum(result["counts"].values()), 4096)
        self.assertEqual(set(result["counts"]), {"00", "11"})
        self.assertIsNone(result["statevector"])
        self.assertEqual(len(result["artifact_sha256"]), 64)

    def test_qiskit_aer_supports_rotation_and_ghz_circuits(self):
        bridge = QuantumBridge()
        aer = next((item for item in bridge.health()["backends"] if item["name"] == "qiskit-aer"), None)
        if aer is None or not aer["available"]:
            self.skipTest("Optional Qiskit Aer runtime is not available in this Python environment")
        circuit = Circuit(3, "ghz-test").h(0).cx(0, 1).cx(0, 2).rz(2, 0.125)
        result = bridge.execute(circuit, backend="qiskit-aer", shots=2048, seed=7)
        self.assertEqual(sum(result["counts"].values()), 2048)
        self.assertTrue(set(result["counts"]).issubset({"000", "111"}))


    def test_cli_bell_artifact_hash_covers_verification(self):
        import json
        import subprocess
        import sys
        output = subprocess.check_output(
            [sys.executable, "-m", "quantum_bridge", "bell", "--shots", "100", "--seed", "4"],
            text=True,
        )
        record = json.loads(output)
        unsigned = {key: value for key, value in record.items() if key != "artifact_sha256"}
        self.assertEqual(record["artifact_sha256"], sha256_json(unsigned))
        self.assertIn("verification", record)

if __name__ == "__main__":
    unittest.main()
