import unittest
from services.next_generation.pbpk_adapter import run

class NextGenerationPBPKAdapterTests(unittest.TestCase):
    def test_emulation_returns_finite_model_outputs(self):
        result = run(0.1, 0.01)
        self.assertEqual(result["model_type"], "emulation_not_simulation")
        self.assertEqual(result["rows"], 11)
        self.assertFalse(result["human_measurement"])
        self.assertFalse(result["clinical_prediction"])
        self.assertGreaterEqual(result["Cmax_mg_L"], 0.0)
        self.assertEqual(len(result["output_sha256"]), 64)

    def test_invalid_time_grid_is_rejected(self):
        with self.assertRaises(ValueError):
            run(0.1, 0.2)

    def test_repeat_run_is_deterministic(self):
        self.assertEqual(run(0.1, 0.01), run(0.1, 0.01))

if __name__ == "__main__":
    unittest.main()
