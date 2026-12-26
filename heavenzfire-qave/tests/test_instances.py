import math, socket, sys, unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from gyroid_instances import (GRID_SIZE, LEVEL_THRESHOLD, EDGE_RADIUS, adjacency_digest,
    build_adjacency, generate_instance, gyroid_slice)
from UnifiedField.QuantumLab.quantum.geometry.gyroid_graph import gyroid_field

class GyroidInstanceTests(unittest.TestCase):
    def test_slice_matches_registered_z_zero_expression(self):
        import numpy as np
        for x, y in ((0.2, 0.4), (1.3, 2.1), (5.9, 0.7)):
            expected = math.sin(x) * math.cos(y) + math.sin(y) + math.sin(x)
            self.assertAlmostEqual(float(gyroid_slice(np.array(x), np.array(y))), expected, places=14)

    def test_registered_grid_and_threshold_generate_seeded_graph(self):
        a = generate_instance(16, 20277226)
        b = generate_instance(16, 20277226)
        self.assertEqual(a.as_dict(), b.as_dict())
        self.assertEqual(a.eligible_count, 776)
        self.assertEqual(len(a.points), 16)
        self.assertEqual(len(a.adjacency), 16)
        self.assertEqual(len(a.graph_sha256), 64)
        self.assertEqual(a.graph_sha256, adjacency_digest(a.adjacency))
        self.assertEqual(a.as_dict()["distance_metric"], "ordinary_euclidean_no_periodic_wrap")

    def test_slice_matches_existing_repository_gyroid_field(self):
        import numpy as np
        for x, y in ((0.2, 0.4), (1.3, 2.1), (5.9, 0.7)):
            expected = gyroid_field(x / (2 * math.pi), y / (2 * math.pi), 0.0)
            self.assertAlmostEqual(float(gyroid_slice(np.array(x), np.array(y))), expected, places=14)

    def test_periodic_field_does_not_mean_periodic_graph_distance(self):
        adjacency = build_adjacency([(0.01, 1.0), (2 * math.pi - 0.01, 1.0)], radius=0.1)
        self.assertEqual(adjacency, ((0, 0), (0, 0)))

    def test_edge_threshold_includes_exact_boundary(self):
        adjacency = build_adjacency([(0.0, 0.0), (0.65, 0.0)], radius=0.65)
        self.assertEqual(adjacency[0][1], 1)

    def test_insufficient_eligible_points_fail_instead_of_changing_threshold(self):
        with self.assertRaisesRegex(RuntimeError, "eligible grid points"):
            generate_instance(2, 7, threshold=1e-16)

    def test_bounds_and_bad_seed_rejected(self):
        for args in ((0, 1), (65, 1), (True, 1), (4, 1.2), (4, 2**63)):
            with self.assertRaises(ValueError):
                generate_instance(*args)

    def test_generator_has_no_socket_egress(self):
        def blocked(*args, **kwargs):
            raise AssertionError("network connect attempted")
        with patch.object(socket.socket, "connect", blocked), patch.object(socket, "create_connection", blocked):
            instance = generate_instance(8, 20269226)
            self.assertEqual(instance.n, 8)

if __name__ == "__main__":
    unittest.main()
