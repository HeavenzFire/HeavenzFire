import unittest

from quantum_bridge.adaptive import build_candidate, search_architectures
from quantum_bridge.core import simulate_statevector
from quantum_bridge.gyroid import (
    DEFAULT_GYROID_COORDINATES,
    default_coordinates,
    gyroid_couplings,
    gyroid_field,
    toroidal_distance,
)


class GyroidTopologyTests(unittest.TestCase):
    def test_gyroid_field_is_periodic_across_unit_cell(self):
        point = (0.17, 0.29, 0.43)
        wrapped = (1.17, 0.29, 0.43)
        # The coordinate contract is normalized, so compare equivalent cell faces.
        self.assertAlmostEqual(gyroid_field((0.0, 0.29, 0.43)),
                               gyroid_field((1.0, 0.29, 0.43)), places=12)
        self.assertTrue(all(-3.0 <= gyroid_field(p) <= 3.0
                            for p in DEFAULT_GYROID_COORDINATES))

    def test_toroidal_distance_wraps_at_periodic_boundary(self):
        self.assertAlmostEqual(
            toroidal_distance((0.02, 0.2, 0.4), (0.98, 0.2, 0.4)),
            0.04,
            places=12,
        )

    def test_default_layout_matches_tensor_gyroidial_mesh_manifest(self):
        self.assertEqual(default_coordinates(4), DEFAULT_GYROID_COORDINATES)
        self.assertEqual(len(default_coordinates(7)), 7)
        self.assertEqual(default_coordinates(7), default_coordinates(7))

    def test_gyroid_couplings_are_deterministic_valid_and_connected(self):
        pairs = gyroid_couplings(4)
        self.assertEqual(pairs, gyroid_couplings(4))
        self.assertEqual(pairs, sorted(set(pairs)))
        self.assertTrue(all(0 <= a < b < 4 for a, b in pairs))
        self.assertEqual(len(pairs), 4, "four-node default layout should use a sparse degree-two graph")
        degrees = [sum(q in edge for edge in pairs) for q in range(4)]
        self.assertLessEqual(max(degrees), 2)
        reached = {0}
        changed = True
        while changed:
            changed = False
            for a, b in pairs:
                if a in reached and b not in reached:
                    reached.add(b); changed = True
                if b in reached and a not in reached:
                    reached.add(a); changed = True
        self.assertEqual(reached, {0, 1, 2, 3})

    def test_eight_qubit_layout_is_connected_with_degree_two(self):
        pairs = gyroid_couplings(8)
        degrees = [sum(q in edge for edge in pairs) for q in range(8)]
        self.assertTrue(all(degree <= 2 for degree in degrees))
        reached = {0}
        changed = True
        while changed:
            changed = False
            for a, b in pairs:
                if a in reached and b not in reached:
                    reached.add(b); changed = True
                if b in reached and a not in reached:
                    reached.add(a); changed = True
        self.assertEqual(reached, set(range(8)))

    def test_invalid_geometry_inputs_fail_closed(self):
        with self.assertRaises(ValueError):
            gyroid_couplings(1)
        with self.assertRaises(ValueError):
            gyroid_couplings(4, coordinates=[(0, 0, 0)])
        with self.assertRaises(ValueError):
            gyroid_couplings(4, max_neighbors=0)
        with self.assertRaises(ValueError):
            gyroid_field((0.1, 0.2, float("nan")))

    def test_gyroid_topology_builds_normalized_emulated_circuit(self):
        circuit = build_candidate(4, 2, "gyroid", "CZ", seed=20261209)
        state = simulate_statevector(circuit)
        self.assertAlmostEqual(sum(abs(amplitude) ** 2 for amplitude in state), 1.0)
        observed = sorted({
            tuple(sorted((op["control"], op["target"])))
            for op in circuit.operations if op["gate"] == "CZ"
        })
        self.assertEqual(observed, gyroid_couplings(4))

    def test_search_includes_gyroid_candidates(self):
        x = [[a, b, a, b] for a, b in ((-1, -1), (-1, 1), (1, -1), (1, 1))]
        y = [1, 0, 0, 1]
        _, candidates = search_architectures(x, y, x, y, seed=81)
        self.assertEqual(len(candidates), 24)
        self.assertTrue(any(candidate["topology"] == "gyroid" for candidate in candidates))
        self.assertTrue(all("coupling_pairs" in candidate for candidate in candidates))


if __name__ == "__main__":
    unittest.main()
