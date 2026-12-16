import math
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "UnifiedField" / "QuantumLab"))
from quantum.geometry.gyroid_graph import gyroid_field, periodic_distance


class GyroidFieldBaselineTests(unittest.TestCase):
    def test_field_is_finite_and_bounded_on_preregistered_grid(self):
        values = []
        for i in range(13):
            for j in range(13):
                for k in range(13):
                    point = (i / 12, j / 12, k / 12)
                    value = gyroid_field(*point)
                    self.assertTrue(math.isfinite(value))
                    values.append(value)
        self.assertLessEqual(max(abs(value) for value in values), 3.0 + 1e-12)
        self.assertEqual(len(values), 13 ** 3)

    def test_field_is_periodic_in_each_coordinate(self):
        points = ((0.13, 0.27, 0.61), (0.0, 0.5, 1.0), (0.91, 0.04, 0.38))
        for point in points:
            baseline = gyroid_field(*point)
            for axis in range(3):
                shifted = list(point)
                shifted[axis] += 1.0
                self.assertAlmostEqual(gyroid_field(*shifted), baseline, places=12)

    def test_field_has_cyclic_permutation_symmetry(self):
        for point in ((0.13, 0.27, 0.61), (0.2, 0.4, 0.8), (0.0, 0.5, 1.0)):
            x, y, z = point
            self.assertAlmostEqual(gyroid_field(x, y, z), gyroid_field(y, z, x), places=12)

    def test_field_is_odd_under_coordinate_inversion(self):
        for point in ((0.13, 0.27, 0.61), (0.2, 0.4, 0.8), (0.0, 0.5, 1.0)):
            self.assertAlmostEqual(gyroid_field(*(-v for v in point)), -gyroid_field(*point), places=12)

    def test_periodic_distance_wraps_unit_cell_boundaries(self):
        self.assertAlmostEqual(periodic_distance((0.99, 0.5, 0.5), (0.01, 0.5, 0.5)), 0.02, places=12)
        self.assertAlmostEqual(periodic_distance((0.1, 0.2, 0.3), (0.1, 0.2, 0.3)), 0.0, places=12)

    def test_invalid_nonfinite_or_out_of_domain_values_are_rejected(self):
        for point in ((float("nan"), 0.2, 0.3), (1.1, 0.2, 0.3), (True, 0.2, 0.3)):
            with self.assertRaises(ValueError):
                gyroid_field(*point)
        with self.assertRaises(ValueError):
            periodic_distance((0.0, 0.0, 0.0), (1.1, 0.0, 0.0))


if __name__ == "__main__":
    unittest.main()
