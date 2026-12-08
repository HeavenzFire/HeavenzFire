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
        self.assertEqual(result["execution_kind"], "SIMULATION")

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
        statevector = registry.get("statevector-simulator")
        self.assertEqual(statevector.backend_id, "heavenzfire.statevector-simulator")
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
        self.assertEqual(result["execution_kind"], "SIMULATION")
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


if __name__ == "__main__":
    unittest.main()
