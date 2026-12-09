"""HeavenzFire Quantum Bridge with pluggable local emulation providers."""
from .core import (
    Circuit,
    StatevectorEmulator,
    bell_state_circuit,
    ghz_state_circuit,
    simulate_statevector,
    verify_bell_state,
)
from .registry import BackendRegistry, QuantumBridge, QuantumProvider
from .circuits import hardware_efficient_circuit, qaoa_maxcut_circuit, qft_circuit
from .hybrid import HybridQuantumClassifier, HybridQuantumNeuralNetwork
from .adaptive import build_candidate, circuit_features, search_architectures
from .gyroid import gyroid_couplings, gyroid_field, toroidal_distance
from .optimization import SPSAOptimizer
from .morphogenesis import DynamicCircuitMorphogenesis

__all__ = [
    "BackendRegistry",
    "HybridQuantumClassifier",
    "HybridQuantumNeuralNetwork",
    "Circuit",
    "QuantumBridge",
    "QuantumProvider",
    "StatevectorEmulator",
    "SPSAOptimizer",
    "DynamicCircuitMorphogenesis",
    "bell_state_circuit",
    "build_candidate",
    "circuit_features",
    "search_architectures",
    "ghz_state_circuit",
    "gyroid_couplings",
    "gyroid_field",
    "toroidal_distance",
    "hardware_efficient_circuit",
    "qaoa_maxcut_circuit",
    "qft_circuit",
    "simulate_statevector",
    "verify_bell_state",
]
