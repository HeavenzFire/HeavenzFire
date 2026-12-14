import unittest

from quantum.bridge.compute_runtime import (
    BudgetExceeded, ComputeOrchestrator, ComputePolicy, EnergyMeter,
    ResourceUnavailable,
)


class ComputeRuntimeTests(unittest.TestCase):
    def test_cpu_dispatch_returns_result_and_device_label(self):
        runner = ComputeOrchestrator(ComputePolicy(device="cpu", max_workers=1))
        try:
            task = runner.submit(lambda x: x * x, 9)
            self.assertEqual(task["device"], "cpu")
            self.assertEqual(task["future"].result(timeout=3), 81)
        finally:
            runner.close()

    def test_gpu_policy_fails_closed_when_disabled(self):
        runner = ComputeOrchestrator(ComputePolicy(device="cpu", allow_gpu=False))
        try:
            with self.assertRaises(ResourceUnavailable):
                runner.submit(lambda xp: 1, device="gpu")
        finally:
            runner.close()

    def test_bounded_pending_queue(self):
        import threading
        gate = threading.Event()
        runner = ComputeOrchestrator(ComputePolicy(device="cpu", max_workers=1, max_pending=1))
        try:
            first = runner.submit(lambda: gate.wait(2))
            with self.assertRaises(BudgetExceeded):
                runner.submit(lambda: None)
            gate.set()
            first["future"].result(timeout=3)
        finally:
            gate.set()
            runner.close()

    def test_hybrid_loop_alternates_and_stops_on_convergence(self):
        runner = ComputeOrchestrator(ComputePolicy(device="cpu"))
        try:
            seen = []
            def qstep(params, index):
                seen.append(("q", index, params))
                return {"loss": 0.5 if index else 0.8}
            def cstep(params, result, index):
                seen.append(("c", index))
                return params - 1
            report = runner.run_hybrid(
                3, quantum_step=qstep, classical_step=cstep,
                objective=lambda result: result["loss"], max_rounds=8, tolerance=0.01
            )
            self.assertEqual(report["stop_reason"], "converged")
            self.assertEqual(report["rounds"], 2)
            self.assertEqual(report["parameters"], 2)
            self.assertEqual([x[0] for x in seen], ["q", "c", "q"])
        finally:
            runner.close()

    def test_hybrid_loop_respects_round_bound(self):
        runner = ComputeOrchestrator()
        try:
            report = runner.run_hybrid(
                [0], quantum_step=lambda p, i: {"score": 1},
                classical_step=lambda p, r, i: p, max_rounds=3
            )
            self.assertEqual(report["rounds"], 3)
            self.assertEqual(report["stop_reason"], "max_rounds")
        finally:
            runner.close()

    def test_energy_meter_never_fabricates_missing_measurements(self):
        meter = EnergyMeter()
        self.assertEqual(meter.report()["measurement"], "unavailable")
        self.assertIsNone(meter.report()["joules"])

    def test_energy_meter_integrates_supplied_samples(self):
        samples = iter([100.0, 100.0])
        meter = EnergyMeter(lambda: next(samples))
        meter.sample()
        meter.sample()
        self.assertEqual(meter.report()["measurement"], "measured")
        self.assertGreaterEqual(meter.report()["joules"], 0.0)

    def test_policy_bounds(self):
        with self.assertRaises(ValueError):
            ComputePolicy(max_workers=0)
        with self.assertRaises(ValueError):
            ComputePolicy(device="quantum")


if __name__ == "__main__":
    unittest.main()
