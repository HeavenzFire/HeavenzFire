from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from quantum.bridge.api import (analyze, attest, compile, execute, health, measure, verify)
from quantum.bridge.scheduler import ExecutionScheduler, DuplicateJobError, QueueFullError
from quantum.circuits.bell_state import build as bell
from quantum.circuits.ghz_state import build as ghz
from quantum.circuits.variational import build as variational
from quantum.experiments.experiment_runner import run_experiment
from quantum.experiments.provenance import sha256_file
from quantum.geometry.gyroid_graph import gyroid_field, periodic_distance
from quantum.geometry.topology import build_graph


class QuantumBridgeTests(unittest.TestCase):
    def test_health_distinguishes_simulator_and_unconfigured_hardware(self):
        report = health()
        self.assertTrue(report["ok"])
        self.assertEqual(report["backends"]["simulator"]["status"], "available")
        self.assertEqual(report["backends"]["hardware"]["status"], "unavailable")

    def test_classical_emulator_is_distinct_from_simulation_and_hardware(self):
        report = health()
        self.assertEqual(report["backends"]["emulator"]["execution_mode"], "emulation")
        self.assertFalse(report["backends"]["emulator"]["physical_qubits"])
        result = execute(compile(bell(), backend="emulator"), shots=512, seed=369)
        self.assertEqual(result["backend"], "emulator")
        self.assertEqual(result["execution_mode"], "emulation")
        self.assertFalse(result["emulation"]["physical_qubits"])
        self.assertEqual(result["emulation"]["instruction_count"], len(bell()["operations"]))
        trace = result["emulation"]["instruction_trace"]
        self.assertEqual([item["pc"] for item in trace], list(range(len(bell()["operations"]))))
        self.assertEqual([item["opcode"] for item in trace], [op["gate"] for op in bell()["operations"]])
        self.assertTrue(verify(result)["valid"])
        self.assertTrue(set(result["counts"]).issubset({"00", "11"}))

    def test_emulator_matches_reference_statevector_for_all_gate_families(self):
        from quantum.circuits.variational import build as variational

        circuits = [
            {"schema": "heavenzfire.quantum.circuit.v1", "name": "H", "num_qubits": 1,
             "operations": [{"gate": "H", "target": 0}], "metadata": {}},
            {"schema": "heavenzfire.quantum.circuit.v1", "name": "X", "num_qubits": 1,
             "operations": [{"gate": "X", "target": 0}], "metadata": {}},
            {"schema": "heavenzfire.quantum.circuit.v1", "name": "Y", "num_qubits": 1,
             "operations": [{"gate": "Y", "target": 0}], "metadata": {}},
            {"schema": "heavenzfire.quantum.circuit.v1", "name": "RX", "num_qubits": 1,
             "operations": [{"gate": "RX", "target": 0, "angle": 0.37}], "metadata": {}},
            {"schema": "heavenzfire.quantum.circuit.v1", "name": "RY", "num_qubits": 1,
             "operations": [{"gate": "RY", "target": 0, "angle": 1.13}], "metadata": {}},
            {"schema": "heavenzfire.quantum.circuit.v1", "name": "RZ", "num_qubits": 1,
             "operations": [{"gate": "H", "target": 0},
                            {"gate": "RZ", "target": 0, "angle": 0.83}], "metadata": {}},
            bell(), ghz(3), ghz(6), variational([0.1, 0.7, 1.2, 2.4]),
        ]
        for circuit in circuits:
            reference = execute(compile(circuit, backend="simulator"), shots=128, seed=42)
            emulated = execute(compile(circuit, backend="emulator"), shots=128, seed=42)
            errors = [
                abs(complex(*reference_amp) - complex(*emulated_amp))
                for reference_amp, emulated_amp in zip(
                    reference["statevector"], emulated["statevector"]
                )
            ]
            self.assertLess(max(errors, default=0.0), 1e-14, circuit["name"])
            self.assertTrue(verify(emulated)["valid"])
            self.assertEqual(sum(emulated["counts"].values()), 128)

    def test_emulator_executes_maximum_supported_qubit_count(self):
        result = execute(compile(ghz(12), backend="emulator"), shots=256, seed=2026)
        self.assertEqual(len(result["statevector"]), 4096)
        self.assertTrue(set(result["counts"]).issubset({"0" * 12, "1" * 12}))
        self.assertEqual(sum(result["counts"].values()), 256)
        self.assertTrue(verify(result)["valid"])

    def test_execute_rejects_mutated_compiled_circuit(self):
        compiled = compile(bell(), backend="emulator")
        compiled["circuit"]["num_qubits"] = 30
        with self.assertRaisesRegex(ValueError, "1 to 12"):
            execute(compiled, shots=16, seed=1)

        compiled = compile(bell(), backend="emulator")
        compiled["circuit"]["name"] = "tampered"
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            execute(compiled, shots=16, seed=1)

    def test_bell_state_has_only_correlated_ideal_outcomes(self):
        result = execute(compile(bell()), shots=2048, seed=369)
        self.assertTrue(set(measure(result)).issubset({"00", "11"}))
        self.assertEqual(sum(measure(result).values()), 2048)
        self.assertEqual(result["execution_mode"], "simulation")
        self.assertTrue(verify(result)["valid"])

    def test_ghz_state_has_only_all_zero_or_all_one_outcomes(self):
        result = execute(compile(ghz(4)), shots=1024, seed=22)
        self.assertTrue(set(result["counts"]).issubset({"0000", "1111"}))
        self.assertEqual(sum(result["counts"].values()), 1024)

    def test_counts_sum_to_requested_shots(self):
        result = execute(compile(bell()), shots=137, seed=2)
        self.assertEqual(sum(result["counts"].values()), 137)

    def test_state_normalization_is_preserved(self):
        result = execute(compile(variational([0.2, 0.7, -0.4])), shots=200, seed=8)
        self.assertAlmostEqual(result["statevector_norm"], 1.0, places=12)
        self.assertTrue(verify(result)["valid"])

    def test_fixed_seed_is_deterministic(self):
        compiled = compile(bell())
        self.assertEqual(execute(compiled, shots=512, seed=123), execute(compiled, shots=512, seed=123))

    def test_backend_and_software_versions_are_recorded(self):
        result = execute(compile(bell()), shots=8, seed=1)
        self.assertTrue(result["backend_version"])
        self.assertTrue(result["software_version"])
        self.assertEqual(result["backend"], "simulator")

    def test_hardware_execution_fails_closed(self):
        self.assertFalse(health("hardware")["ok"])
        with self.assertRaisesRegex(RuntimeError, "hardware backend unavailable"):
            compile(bell(), backend="hardware")

    def test_execute_revalidates_mutated_compiled_circuit_before_backend_dispatch(self):
        compiled = compile(bell())
        compiled["circuit"]["num_qubits"] = 30
        with self.assertRaisesRegex(ValueError, "1 to 12"):
            execute(compiled, shots=8)

    def test_execute_rejects_compiled_circuit_digest_mismatch(self):
        compiled = compile(bell())
        compiled["circuit"]["operations"][0]["gate"] = "X"
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            execute(compiled, shots=8)

    def test_result_circuit_is_a_snapshot_not_a_mutable_compiled_reference(self):
        compiled = compile(bell())
        result = execute(compiled, shots=8)
        compiled["circuit"]["operations"][0]["gate"] = "X"
        self.assertEqual(result["circuit"]["operations"][0]["gate"], "H")

    def test_verify_rejects_mutated_result_circuit_digest(self):
        result = execute(compile(bell()), shots=8)
        result["circuit"]["operations"][0]["gate"] = "X"
        self.assertFalse(verify(result)["valid"])
        with self.assertRaisesRegex(ValueError, "result circuit digest mismatch"):
            analyze(result)

    def test_zero_shot_and_boolean_count_results_are_rejected(self):
        result = execute(compile(bell()), shots=8)
        result["shots"] = 0
        result["counts"] = {"00": 0}
        self.assertFalse(verify(result)["valid"])
        with self.assertRaisesRegex(ValueError, "positive integer"):
            analyze(result)

        result = execute(compile(bell()), shots=8)
        result["counts"] = {"00": True, "11": 7}
        self.assertFalse(verify(result)["valid"])

    def test_scheduler_copies_circuit_at_submission(self):
        scheduler = ExecutionScheduler(max_pending=2)
        circuit = bell()
        job = scheduler.submit(circuit, idempotency_key="snapshot-bell", shots=16)
        circuit["operations"][0]["gate"] = "X"
        completed = scheduler.run_next()
        self.assertEqual(completed["status"], "completed")
        self.assertEqual(scheduler.result(job["job_id"])["circuit"]["operations"][0]["gate"], "H")

    def test_circuit_validation_rejects_invalid_gate_and_qubit_count(self):
        bad = bell()
        bad["operations"][0]["gate"] = "MAGIC"
        with self.assertRaisesRegex(ValueError, "unsupported gate"):
            compile(bad)
        bad = bell()
        bad["num_qubits"] = 99
        with self.assertRaisesRegex(ValueError, "1 to 12"):
            compile(bad)

    def test_measurement_and_analysis_are_consistent(self):
        result = execute(compile(bell()), shots=100, seed=5)
        report = analyze(result)
        self.assertEqual(report["shots"], 100)
        self.assertAlmostEqual(sum(report["probabilities"].values()), 1.0)
        self.assertEqual(report["distinct_outcomes"], 2)

    def test_attestation_hashes_record_and_artifact(self):
        with tempfile.TemporaryDirectory() as directory:
            artifact = Path(directory) / "result.json"
            artifact.write_text('{"evidence":true}\n', encoding="utf-8")
            proof = attest({"schema": "test", "value": 42}, [str(artifact)])
            self.assertEqual(proof["artifacts"][0]["sha256"], sha256_file(artifact))
            self.assertEqual(len(proof["record_sha256"]), 64)
            self.assertEqual(len(proof["attestation_sha256"]), 64)

    def test_experiment_runner_persists_reproducible_record(self):
        with tempfile.TemporaryDirectory() as directory:
            record = run_experiment(bell(), shots=32, seed=17, output_dir=directory)
            artifact = Path(record["artifact_path"])
            self.assertTrue(artifact.is_file())
            stored = json.loads(artifact.read_text(encoding="utf-8"))
            self.assertEqual(stored["execution_mode"], "simulation")
            self.assertTrue(stored["verification"]["valid"])
            self.assertEqual(record["attestation"]["artifacts"][0]["sha256"], sha256_file(artifact))

    def test_concurrent_identical_experiments_publish_independent_attested_artifacts(self):
        from concurrent.futures import ThreadPoolExecutor

        with tempfile.TemporaryDirectory() as directory:
            with ThreadPoolExecutor(max_workers=4) as pool:
                records = list(pool.map(
                    lambda seed: run_experiment(bell(), shots=32, seed=seed, output_dir=directory),
                    [17, 17, 17, 17]
                ))
            paths = [record["artifact_path"] for record in records]
            self.assertEqual(len(set(paths)), 4)
            for record in records:
                artifact = Path(record["artifact_path"])
                self.assertTrue(artifact.is_file())
                self.assertEqual(record["attestation"]["artifacts"][0]["sha256"], sha256_file(artifact))

    def test_scheduler_is_serial_and_idempotency_keys_are_unique(self):
        scheduler = ExecutionScheduler(max_pending=2)
        job = scheduler.submit(bell(), idempotency_key="bell-1", shots=16)
        self.assertEqual(job["status"], "queued")
        with self.assertRaises(DuplicateJobError):
            scheduler.submit(bell(), idempotency_key="bell-1", shots=16)
        completed = scheduler.run_next()
        self.assertEqual(completed["status"], "completed")
        self.assertEqual(sum(scheduler.result(job["job_id"])["counts"].values()), 16)

    def test_scheduler_enforces_queue_bound(self):
        scheduler = ExecutionScheduler(max_pending=1)
        scheduler.submit(bell(), idempotency_key="one")
        with self.assertRaises(QueueFullError):
            scheduler.submit(bell(), idempotency_key="two")

    def test_gyroid_field_and_periodic_boundary_distance(self):
        self.assertAlmostEqual(gyroid_field(0.0, 0.0, 0.0), 0.0)
        self.assertLess(periodic_distance((0.02, 0.2, 0.4), (0.98, 0.2, 0.4)), 0.05)

    def test_topology_builder_is_deterministic_and_plan_only(self):
        nodes = [{"id": "a", "position": (0.02, 0.2, 0.4)},
                 {"id": "b", "position": (0.98, 0.2, 0.4)},
                 {"id": "c", "position": (0.5, 0.5, 0.5)}]
        self.assertEqual(build_graph(nodes), build_graph(list(reversed(nodes))))
        graph = build_graph(nodes)
        self.assertEqual(graph["mode"], "PLAN_ONLY")
        self.assertTrue(all(edge["from"] != edge["to"] for edge in graph["edges"]))

    def test_variational_builder_rejects_nonfinite_angles(self):
        with self.assertRaises(ValueError):
            variational([float("nan")])


if __name__ == "__main__":
    unittest.main()
