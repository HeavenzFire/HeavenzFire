import unittest
from compare_runs import compare


class CompareRunsTests(unittest.TestCase):
    def test_within_declared_tolerance_passes(self):
        result = compare({"cmax": 10.0}, {"cmax": 10.05}, {"cmax": 0.1})
        self.assertTrue(result["pass"])

    def test_outside_declared_tolerance_fails(self):
        result = compare({"cmax": 10.0}, {"cmax": 10.2}, {"cmax": 0.1})
        self.assertFalse(result["pass"])

    def test_metric_set_mismatch_fails(self):
        result = compare({"cmax": 10.0}, {"auc": 10.0}, {"cmax": 0.1})
        self.assertFalse(result["pass"])

    def test_missing_tolerance_is_rejected(self):
        with self.assertRaises(ValueError):
            compare({"cmax": 10.0}, {"cmax": 10.0}, {})

    def test_boolean_tolerance_is_rejected(self):
        with self.assertRaises(ValueError):
            compare({"cmax": 10.0}, {"cmax": 10.0}, {"cmax": True})

    def test_nonfinite_tolerance_is_rejected(self):
        with self.assertRaises(ValueError):
            compare({"cmax": 10.0}, {"cmax": 10.0}, {"cmax": float("inf")})

    def test_nonfinite_metric_is_rejected(self):
        with self.assertRaises(ValueError):
            compare({"cmax": float("nan")}, {"cmax": 10.0}, {"cmax": 0.1})

    def test_boolean_metric_is_rejected(self):
        with self.assertRaises(ValueError):
            compare({"cmax": True}, {"cmax": 1.0}, {"cmax": 0.1})


if __name__ == "__main__":
    unittest.main()
