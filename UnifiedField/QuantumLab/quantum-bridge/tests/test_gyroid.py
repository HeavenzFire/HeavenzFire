import unittest

from quantum_bridge.adaptive import build_candidate
from quantum_bridge.gyroid import gyroid_couplings, gyroid_field, toroidal_distance
from quantum_bridge.core import Circuit


class GyroidTopologyTests(unittest.TestCase):
    def test_field_is_periodic_at_unit_cell_boundaries(self):
        self.assertAlmostEqual(gyroid_field((0.0, 0.2, 0.4)),
                               gyroid_field((1.0, 0.2, 0.4)), places=12)

    def test_toroidal_distance_uses_short_periodic_path(self):
        distance = toroidal_distance((0.02, 0.2, 0.4), (0.98, 0.2, 0.4))
        self.assertAlmostEqual(distance, 0.04, places=12)

    def test_couplings_are_deterministic_sorted_and_undirected(self):
        first = gyroid_couplings(4)
        second = gyroid_couplings(4)
        self.assertEqual(first, second)
        self.assertEqual(first, sorted(set(first)))
        self.assertTrue(all(0 <= a < b < 4 for a, b in first))
        degrees = [sum(node in pair for pair in first) for node in range(4)]
        self.assertTrue(all(degree <= 2 for degree in degrees))

    def test_gyroid_topology_builds_valid_circuit(self):
        circuit = build_candidate(4, 1, "gyroid", "CX", seed=11)
        self.assertIsInstance(circuit, Circuit)
        self.assertGreater(sum(op["gate"] == "CX" for op in circuit.operations), 0)

    def test_invalid_dimensions_and_coordinates_are_rejected(self):
        with self.assertRaises(ValueError):
            gyroid_couplings(1)
        with self.assertRaises(ValueError):
            gyroid_field((True, 0.2, 0.4))
        with self.assertRaises(ValueError):
            gyroid_couplings(4, coordinates=[(0.0, 0.0, 0.0)])
        self.assertTrue(all(
            sum(node in pair for pair in gyroid_couplings(4, max_neighbors=1)) <= 1
            for node in range(4)
        ))


if __name__ == "__main__":
    unittest.main()
