"""Pure-NumPy energy-conserving Tesla-mesh emulation; not hardware evidence."""
from __future__ import annotations
from dataclasses import asdict, dataclass
import json
from pathlib import Path
from typing import Iterable
import numpy as np

SCHUMANN_REFERENCE_HZ = 7.83  # phase epoch only; 0 W
DEFAULT_CARRIER_HZ = 33_144.0
QUAD_UP_EFFICIENCY = 0.9025
QUADRUPLER_TOTAL_EFFICIENCY = QUAD_UP_EFFICIENCY
ARRAY_SIZE = 9

@dataclass(frozen=True)
class MeshResult:
    input_watts: float
    output_watts: float
    efficiency: float
    mean_link_eta: float
    phase_coherence: float
    harmonic_convergence: float
    carrier_hz: float
    quadrupled_carrier_hz: float
    schumann_reference_hz: float
    schumann_power_watts: float
    relay_count: int
    distances_m: tuple[float, ...]
    final_phase_rad: tuple[float, ...]
    def to_dict(self) -> dict:
        return asdict(self)


def distance_eta(distance_m: float) -> float:
    """Assume eta=1 cap through 2m; log-interpolate supplied 3m/5m anchors."""
    d = float(distance_m)
    if not np.isfinite(d) or d < 0:
        raise ValueError("distance must be finite and non-negative")
    if d <= 2.0:
        return 1.0
    if d > 5.0:
        return 0.0  # conservative: no extrapolation beyond supplied envelope
    return float(np.exp(np.interp(d, [2.0, 3.0, 5.0], np.log([1.0, 0.187, 0.009]))))


def ring_adjacency(n: int = ARRAY_SIZE) -> np.ndarray:
    if n < 3:
        raise ValueError("mesh requires at least three relays")
    a = np.zeros((n, n), dtype=float)
    for i in range(n):
        a[i, (i - 1) % n] = a[i, (i + 1) % n] = 1.0
    return a


def phase_lock(*, n: int = ARRAY_SIZE, steps: int = 2000, dt_s: float = 1e-4,
               carrier_hz: float = DEFAULT_CARRIER_HZ,
               schumann_reference_hz: float = SCHUMANN_REFERENCE_HZ,
               coupling: float = 35.0, pll_gain: float = 18.0,
               frequency_offsets_hz: Iterable[float] | None = None,
               initial_phases_rad: Iterable[float] | None = None,
               schumann_phase_rad: float = 0.0) -> np.ndarray:
    """Ring-coupled Kuramoto + common baseband PLL; reference injects no power.

    Schumann sets phase epoch only. Carrier frequency is independently tunable;
    baseband integration avoids aliasing the RF carrier at the control timestep.
    """
    if steps <= 0 or dt_s <= 0 or carrier_hz <= 0 or schumann_reference_hz <= 0:
        raise ValueError("steps, dt, and both frequencies must be positive")
    offsets = np.zeros(n) if frequency_offsets_hz is None else np.asarray(frequency_offsets_hz, float)
    phases = np.linspace(-0.8, 0.8, n) if initial_phases_rad is None else np.asarray(initial_phases_rad, float).copy()
    if offsets.shape != (n,) or phases.shape != (n,) or not np.all(np.isfinite(offsets)) or not np.all(np.isfinite(phases)):
        raise ValueError("phase inputs must be finite vectors of shape (n,)")
    a = ring_adjacency(n)
    degree = a.sum(axis=1)
    reference_phase = float(schumann_phase_rad)  # Schumann phase epoch, not power
    for _ in range(steps):
        neighbor = np.sum(a * np.sin(phases[None, :] - phases[:, None]), axis=1) / degree
        pll_error = np.sin(reference_phase - phases)
        phases += dt_s * (2*np.pi*offsets + coupling*neighbor + pll_gain*pll_error)
        phases = np.angle(np.exp(1j * phases))
    return phases


def coherence(phases_rad: Iterable[float], amplitudes: Iterable[float] | None = None) -> float:
    p = np.asarray(phases_rad, float)
    amp = np.ones_like(p) if amplitudes is None else np.asarray(amplitudes, float)
    if p.ndim != 1 or amp.shape != p.shape or p.size == 0:
        raise ValueError("phases/amplitudes must be non-empty vectors of equal length")
    if not np.all(np.isfinite(p)) or not np.all(np.isfinite(amp)) or np.any(amp < 0):
        raise ValueError("phases/amplitudes must be finite; amplitudes non-negative")
    denom = float(amp.sum())
    if denom == 0:
        return 0.0
    return float(np.clip(abs(np.sum(amp*np.exp(1j*p)))**2 / denom**2, 0, 1))


def harmonic_convergence(phases_rad: Iterable[float], max_harmonic: int = 4) -> float:
    p = np.asarray(phases_rad, float)
    if max_harmonic < 1:
        raise ValueError("max_harmonic must be positive")
    return float(np.mean([coherence(h*p) for h in range(1, max_harmonic+1)]))


def emulate_mesh(*, input_watts: float = 10.0, distances_m: Iterable[float] = (2.0,)*ARRAY_SIZE,
                 carrier_hz: float = DEFAULT_CARRIER_HZ, seed: int = 20261221,
                 steps: int = 2000, dt_s: float = 1e-4, frequency_jitter_hz: float = 0.25,
                 initial_phase_spread_rad: float = 0.8, coupling: float = 35.0,
                 pll_gain: float = 18.0) -> MeshResult:
    if not np.isfinite(input_watts) or input_watts < 0:
        raise ValueError("input_watts must be finite and non-negative")
    if not np.isfinite(carrier_hz) or carrier_hz <= 0:
        raise ValueError("carrier_hz must be finite and positive")
    distances = np.asarray(tuple(distances_m), float)
    if distances.shape != (ARRAY_SIZE,):
        raise ValueError(f"exactly {ARRAY_SIZE} relay distances are required")
    etas = np.array([distance_eta(d) for d in distances])
    rng = np.random.default_rng(seed)
    offsets = rng.normal(0, frequency_jitter_hz, ARRAY_SIZE)
    initial = rng.uniform(-initial_phase_spread_rad, initial_phase_spread_rad, ARRAY_SIZE)
    phases = phase_lock(n=ARRAY_SIZE, steps=steps, dt_s=dt_s, carrier_hz=carrier_hz,
                        frequency_offsets_hz=offsets, initial_phases_rad=initial,
                        coupling=coupling, pll_gain=pll_gain)
    phase_coherence = coherence(phases, np.sqrt(etas))
    mean_eta = float(etas.mean())
    # Two idealized cascaded doublers: f -> 2f -> 4f; supplied total eta=.9025.
    efficiency = float(np.clip(mean_eta * phase_coherence * QUAD_UP_EFFICIENCY, 0, 1))
    return MeshResult(float(input_watts), float(input_watts*efficiency), efficiency, mean_eta,
                      phase_coherence, harmonic_convergence(phases), float(carrier_hz),
                      float(4*carrier_hz), SCHUMANN_REFERENCE_HZ, 0.0, ARRAY_SIZE,
                      tuple(float(x) for x in distances), tuple(float(x) for x in phases))


def write_demo_results(path: str | Path) -> dict:
    cases = {"2m_uniform": (2.0,)*9, "3m_uniform": (3.0,)*9,
             "5m_uniform": (5.0,)*9,
             "mixed_2_3_5m": (2.0,2.0,2.0,3.0,3.0,3.0,5.0,5.0,5.0)}
    runs = {k: emulate_mesh(distances_m=v).to_dict() for k,v in cases.items()}
    result = {"schema": "heavenzfire.tesla_mesh_emulation.v1",
              "classification": "PURE_NUMPY_EMULATION_NOT_HARDWARE_MEASUREMENT",
              "assumptions": {"array": "nine relay elements in bidirectional ring",
                "eta_2m": "assumed unity cap; not measured", "eta_3m": 0.187, "eta_5m": 0.009,
                "interpolation": "log-linear", "beyond_5m": "zero transfer; outside supplied envelope",
                "phase_reference": "7.83 Hz Schumann phase epoch only; 0 W",
                "carrier_hz": DEFAULT_CARRIER_HZ, "quadrupler": "two idealized doublers; total eta=.9025",
                "power_model": "Pout=Pin*mean(distance_eta)*normalized phase coherence*.9025",
                "not_included": ["Maxwell propagation", "antenna matching", "regulatory limits",
                  "rectifier nonlinearities", "thermal model", "instrument uncertainty", "storage effects"]},
              "runs": runs, "claim_boundary": "No free-power, over-unity, or hardware-performance claim."}
    Path(path).write_text(json.dumps(result, indent=2, sort_keys=True)+"\n", encoding="utf-8")
    return result

if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--results", default="emulation_results.json")
    args = parser.parse_args()
    result = write_demo_results(args.results)
    for name, run in result["runs"].items():
        print(f"{name}: Pin={run['input_watts']:.6f} W Pout={run['output_watts']:.6f} W eta={run['efficiency']:.6f} coherence={run['phase_coherence']:.6f}")
