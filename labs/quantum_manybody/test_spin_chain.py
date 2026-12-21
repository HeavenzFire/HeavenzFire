import unittest
import numpy as np
from labs.quantum_manybody.spin_chain import (
    dense_hamiltonian, lanczos_ground_state, make_instance, matvec, z_basis_samples,
)


class ManyBodyHamiltonianTests(unittest.TestCase):
    def test_matrix_is_hermitian(self):
        h = dense_hamiltonian(make_instance(5, 19))
        np.testing.assert_allclose(h, h.conj().T, atol=1e-12)

    def test_matvec_matches_dense_product(self):
        model = make_instance(5, 20)
        h = dense_hamiltonian(model)
        rng = np.random.default_rng(21)
        vector = rng.normal(size=32) + 1j * rng.normal(size=32)
        np.testing.assert_allclose(matvec(model, vector), h @ vector, atol=1e-12)

    def test_lanczos_matches_dense_ground_energy(self):
        model = make_instance(5, 22)
        exact = float(np.linalg.eigvalsh(dense_hamiltonian(model))[0])
        result = lanczos_ground_state(model, seed=23, maxiter=64, tol=1e-10)
        self.assertTrue(result["converged"])
        self.assertLessEqual(result["residual"], 1e-10)
        self.assertAlmostEqual(result["energy"], exact, places=9)
        self.assertAlmostEqual(float(np.linalg.norm(result["state"])), 1.0, places=12)

    def test_shuffled_control_preserves_coupling_multisets(self):
        a, b = make_instance(8, 24), make_instance(8, 24, shuffled=True)
        for name in ("jxy", "jz", "j2", "hz"):
            np.testing.assert_allclose(np.sort(getattr(a, name)), np.sort(getattr(b, name)))

    def test_sampling_is_reproducible(self):
        state = np.zeros(16, dtype=np.complex128)
        state[1] = state[8] = 1 / np.sqrt(2)
        a = z_basis_samples(state, 4, 1000, 25)
        b = z_basis_samples(state, 4, 1000, 25)
        self.assertEqual(a, b)
        self.assertEqual(sum(a.values()), 1000)
        self.assertTrue(set(a).issubset({"0001", "1000"}))


if __name__ == "__main__":
    unittest.main()
