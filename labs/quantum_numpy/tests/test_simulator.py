import numpy as np
import pytest

from labs.quantum_numpy import Circuit, NoiseModel, StateVector


def test_initial_state_and_normalization():
    state = StateVector(2)
    np.testing.assert_allclose(state.state, [1, 0, 0, 0])
    state = StateVector(1, [3, 4])
    np.testing.assert_allclose(np.linalg.norm(state.state), 1.0)


def test_hadamard_probabilities_and_analytic_rx():
    state = StateVector(1).h(0)
    np.testing.assert_allclose(state.probabilities(), [0.5, 0.5])
    theta = 0.73
    state = StateVector(1).ry(0, theta)
    np.testing.assert_allclose(
        state.probabilities(),
        [np.cos(theta / 2) ** 2, np.sin(theta / 2) ** 2],
        atol=1e-12,
    )


def test_bell_state_and_cnot_basis_action():
    state = Circuit(2).h(0).cnot(0, 1).run()
    np.testing.assert_allclose(state.state, [1 / np.sqrt(2), 0, 0, 1 / np.sqrt(2)])
    state = StateVector(2).x(0).cnot(0, 1)
    np.testing.assert_allclose(state.state, [0, 0, 0, 1])


def test_controlled_phase_and_swap():
    state = StateVector(2, [0, 0, 0, 1]).cz(0, 1)
    np.testing.assert_allclose(state.state, [0, 0, 0, -1])
    state = StateVector(2).x(0).swap(0, 1)
    np.testing.assert_allclose(state.state, [0, 0, 1, 0])


def test_measurement_collapses_and_sampling_is_reproducible():
    rng = np.random.default_rng(7)
    state = StateVector(1).h(0)
    bit = state.measure(0, rng)
    assert bit in (0, 1)
    assert state.probabilities()[bit] == pytest.approx(1.0)
    a = StateVector(1).h(0).sample(100, np.random.default_rng(11))
    b = StateVector(1).h(0).sample(100, np.random.default_rng(11))
    assert a == b and sum(a.values()) == 100


def test_noise_zero_is_identity_and_bit_flip_extremes():
    state = Circuit(1).x(0).run(noise=NoiseModel(bit_flip=0), rng=np.random.default_rng(1))
    np.testing.assert_allclose(state.state, [0, 1])
    state = Circuit(1).x(0).run(noise=NoiseModel(bit_flip=1), rng=np.random.default_rng(1))
    np.testing.assert_allclose(state.state, [1, 0])


def test_amplitude_damping_relaxes_excited_state():
    state = StateVector(1).x(0)
    state.apply_kraus(
        [np.array([[1, 0], [0, np.sqrt(0.75)]]),
         np.array([[0, 0.5], [0, 0]])],
        0, np.random.default_rng(4),
    )
    # Seed 4 selects the amplitude-damping jump branch (|1> -> |0>).
    np.testing.assert_allclose(state.state, [1.0, 0.0])


def test_invalid_inputs_fail_closed():
    with pytest.raises(ValueError):
        StateVector(0)
    with pytest.raises(ValueError):
        StateVector(2).h(2)
    with pytest.raises(ValueError):
        StateVector(1).cnot(0, 0)
    with pytest.raises(ValueError):
        NoiseModel(bit_flip=1.1)
