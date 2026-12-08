import unittest

import quantum_runner


BELL = {
    "name": "runner-bell",
    "qubits": 2,
    "operations": [
        {"gate": "h", "target": 0},
        {"gate": "cx", "control": 0, "target": 1},
    ],
}


class QuantumRunnerTests(unittest.TestCase):
    def test_health_reports_simulator_and_no_hardware(self):
        result = quantum_runner.execute({"action": "health"})
        self.assertEqual(result["service"], "unifiedfield-quantum-bridge")
        self.assertTrue(result["simulation_ready"])
        self.assertFalse(result["hardware_ready"])
        self.assertTrue(any(item["name"] == "statevector-simulator" and item["available"]
                            for item in result["backends"]))

    def test_statevector_backend_returns_attested_job_record(self):
        result = quantum_runner.execute({
            "action": "execute", "backend": "statevector-simulator",
            "shots": 2048, "seed": 144, "circuit": BELL,
        })
        record = result["result"]
        self.assertEqual(result["schema_version"], "heavenzfire.quantum-job-result.v1")
        self.assertEqual(record["backend_name"], "statevector-simulator")
        self.assertFalse(record["hardware_execution"])
        self.assertEqual(sum(record["counts"].values()), 2048)
        self.assertEqual(len(record["artifact_sha256"]), 64)

    def test_qiskit_aer_backend_uses_same_circuit_contract(self):
        health = quantum_runner.execute({"action": "health"})
        aer = next((item for item in health["backends"] if item["name"] == "qiskit-aer"), None)
        if aer is None or not aer["available"]:
            self.skipTest("Optional Qiskit Aer runtime is unavailable")
        result = quantum_runner.execute({
            "action": "execute", "backend": "qiskit-aer",
            "shots": 2048, "seed": 144, "circuit": BELL,
        })
        record = result["result"]
        self.assertEqual(record["backend_name"], "qiskit-aer")
        self.assertEqual(record["backend_id"], "qiskit-aer:aer_simulator")
        self.assertFalse(record["hardware_execution"])
        self.assertEqual(sum(record["counts"].values()), 2048)
        self.assertEqual(set(record["counts"]), {"00", "11"})

    def test_hardware_and_unknown_backends_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "backend_not_allowed"):
            quantum_runner.execute({
                "action": "execute", "backend": "quantum-hardware",
                "circuit": BELL,
            })

    def test_resource_limits_and_unknown_gates_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "shots_must_be_integer"):
            quantum_runner.execute({
                "action": "execute", "shots": 100001, "circuit": BELL,
            })
        invalid = {
            "qubits": 2,
            "operations": [{"gate": "execute-python", "target": 0}],
        }
        with self.assertRaisesRegex(ValueError, "gate_unsupported"):
            quantum_runner.execute({"action": "execute", "circuit": invalid})

    def test_qubit_and_seed_limits_are_rejected(self):
        invalid = {"qubits": 13, "operations": []}
        with self.assertRaisesRegex(ValueError, "qubits_must_be_integer"):
            quantum_runner.execute({"action": "execute", "circuit": invalid})
        with self.assertRaisesRegex(ValueError, "seed_must_be_nonnegative"):
            quantum_runner.execute({
                "action": "execute", "seed": -1, "circuit": BELL,
            })


if __name__ == "__main__":
    unittest.main()
