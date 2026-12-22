import unittest
import numpy as np

from emulator import (
    ARRAY_SIZE, DEFAULT_CARRIER_HZ, QUADRUPLER_TOTAL_EFFICIENCY,
    SCHUMANN_REFERENCE_HZ, coherence, distance_eta, emulate_mesh,
    harmonic_convergence, phase_lock, ring_adjacency,
)


class TeslaMeshTests(unittest.TestCase):
    def test_nine_relay_ring(self):
        a = ring_adjacency(ARRAY_SIZE)
        self.assertEqual(a.shape, (9, 9))
        self.assertTrue(np.all(a.sum(axis=1) == 2))
        self.assertEqual(int(a.sum()), 18)

    def test_distance_eta_anchors_and_cap(self):
        self.assertEqual(distance_eta(0), 1.0)
        self.assertEqual(distance_eta(2), 1.0)
        self.assertAlmostEqual(distance_eta(3), 0.187, places=12)
        self.assertAlmostEqual(distance_eta(5), 0.009, places=12)
        self.assertEqual(distance_eta(5.01), 0.0)
        self.assertGreater(distance_eta(2.5), distance_eta(3.0))
        self.assertGreater(distance_eta(3.0), distance_eta(4.0))

    def test_invalid_distance_rejected(self):
        with self.assertRaises(ValueError):
            distance_eta(-0.1)
        with self.assertRaises(ValueError):
            distance_eta(float("nan"))

    def test_two_stage_quadrupler_frequency_and_efficiency(self):
        result = emulate_mesh(carrier_hz=DEFAULT_CARRIER_HZ, distances_m=(2.0,) * 9)
        self.assertAlmostEqual(result.quadrupled_carrier_hz, 4 * DEFAULT_CARRIER_HZ)
        self.assertEqual(QUADRUPLER_TOTAL_EFFICIENCY, 0.9025)

    def test_schumann_is_reference_not_power(self):
        result = emulate_mesh()
        self.assertEqual(result.schumann_reference_hz, SCHUMANN_REFERENCE_HZ)
        self.assertEqual(result.schumann_power_watts, 0.0)

    def test_power_out_never_exceeds_power_in(self):
        for d in (2.0, 3.0, 5.0):
            result = emulate_mesh(input_watts=13.7, distances_m=(d,) * 9)
            self.assertGreaterEqual(result.output_watts, 0.0)
            self.assertLessEqual(result.output_watts, result.input_watts)

    def testmzero_input_zero_output(self):
        result = emulate_mesh(input_watts=0.0)
        self.assertEqual(result.output_watts, 0.0)

    def test_perfect_phase_coherence(self):
        self.assertAlmostEqual(coherence(np.zeros(9)), 1.0, places=12)
        self.assertAlmostEqual(harmonic_convergence(np.zeros(9)), 1.0, places=12)

    def test_phase_lock_is_deterministic_and_bounded(self):
        kwargs = dict(n=9, steps=500, carrier_hz=33144.0,
                      frequency_offsets_hz=np.linspace(-0.1, 0.1, 9),
                      initial_phases_rad=np.linspace(-0.4, 0.4, 9))
        a = phase_lock(**kwargs)
        b = phase_lock(**kwargs)
        np.testing.assert_allclose(a, b, rtol=0, atol=0)
        self.assertTrue(np.all(a >= -np.pi))
        self.assertTrue(np.all(a <= np.pi))

    def test_emulation_reproducible_and_nine_nodes(self):
        a = emulate_mesh(seed=123)
        b = emulate_mesh(seed=123)
        self.assertEqual(a, b)
        self.assertEqual(a.relay_count, 9)
        self.assertEqual(len(a.final_phase_rad), 9)

    def test_phase_misalignment_reduces_coherence(self):
        aligned = coherence(np.zeros(9))
        misaligned = coherence(np.linspace(-np.pi, np.pi, 9, endpoint=False))
        self.assertGreater(aligned, misaligned)

    def test_bad_power_and_distance_vector_rejected(self):
        with self.assertRaises(ValueError):
            emulate_mesh(input_watts=-1)
        with self.assertRaises(ValueError):
            emulate_mesh(distances_m=(2.0,) * 8)


if __name__ == "__main__":
    unittest.main()
