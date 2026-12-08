"""Dependency-free statevector simulator and provenance-aware quantum bridge."""
from __future__ import annotations
import hashlib, json, math, random
from dataclasses import dataclass, field
from typing import Any

SCHEMA = "heavenzfire.quantum-execution.v1"
SIMULATOR_ID = "heavenzfire.statevector-simulator"
SIMULATOR_VERSION = "0.1.0"
MAX_QUBITS = 12
MAX_SHOTS = 1_000_000


def _canonical_json(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def sha256_json(value: Any) -> str:
    return hashlib.sha256(_canonical_json(value).encode("utf-8")).hexdigest()


@dataclass
class Circuit:
    """Qubit zero is the least-significant state-vector bit."""
    num_qubits: int
    name: str = "circuit"
    operations: list[dict[str, Any]] = field(default_factory=list)

    def __post_init__(self) -> None:
        if isinstance(self.num_qubits, bool) or not isinstance(self.num_qubits, int):
            raise TypeError("num_qubits must be an integer")
        if not 1 <= self.num_qubits <= MAX_QUBITS:
            raise ValueError(f"num_qubits must be between 1 and {MAX_QUBITS}")
        if not isinstance(self.name, str) or not self.name.strip():
            raise ValueError("circuit name must be non-empty")

    def _q(self, q: int) -> int:
        if isinstance(q, bool) or not isinstance(q, int) or not 0 <= q < self.num_qubits:
            raise ValueError(f"qubit index must be in [0, {self.num_qubits - 1}]")
        return q

    def _single(self, gate: str, q: int, angle: float | None = None) -> "Circuit":
        op: dict[str, Any] = {"gate": gate, "target": self._q(q)}
        if angle is not None:
            if not isinstance(angle, (int, float)) or not math.isfinite(angle):
                raise ValueError("gate angle must be finite")
            op["angle"] = float(angle)
        self.operations.append(op)
        return self

    def h(self, q: int) -> "Circuit": return self._single("H", q)
    def x(self, q: int) -> "Circuit": return self._single("X", q)
    def y(self, q: int) -> "Circuit": return self._single("Y", q)
    def z(self, q: int) -> "Circuit": return self._single("Z", q)
    def rx(self, q: int, angle: float) -> "Circuit": return self._single("RX", q, angle)
    def ry(self, q: int, angle: float) -> "Circuit": return self._single("RY", q, angle)
    def rz(self, q: int, angle: float) -> "Circuit": return self._single("RZ", q, angle)

    def cx(self, control: int, target: int) -> "Circuit":
        control, target = self._q(control), self._q(target)
        if control == target: raise ValueError("control and target must differ")
        self.operations.append({"gate": "CX", "control": control, "target": target})
        return self

    def cz(self, control: int, target: int) -> "Circuit":
        control, target = self._q(control), self._q(target)
        if control == target: raise ValueError("control and target must differ")
        self.operations.append({"gate": "CZ", "control": control, "target": target})
        return self

    def to_dict(self) -> dict[str, Any]:
        return {"name": self.name, "num_qubits": self.num_qubits,
                "operations": [dict(op) for op in self.operations]}


def bell_state_circuit() -> Circuit:
    return Circuit(2, "bell-state").h(0).cx(0, 1)


def ghz_state_circuit(num_qubits: int = 3) -> Circuit:
    if isinstance(num_qubits, bool) or not isinstance(num_qubits, int) or num_qubits < 2:
        raise ValueError("GHZ circuit requires at least two qubits")
    circuit = Circuit(num_qubits, "ghz-state").h(0)
    for target in range(1, num_qubits): circuit.cx(0, target)
    return circuit


def _apply_single(state: list[complex], target: int, matrix: tuple) -> None:
    mask = 1 << target
    for low in range(len(state)):
        if low & mask: continue
        high = low | mask
        a0, a1 = state[low], state[high]
        state[low] = matrix[0][0] * a0 + matrix[0][1] * a1
        state[high] = matrix[1][0] * a0 + matrix[1][1] * a1


def _matrix(op: dict[str, Any]) -> tuple:
    gate = op["gate"]
    if gate == "H":
        s = 1 / math.sqrt(2); return ((s, s), (s, -s))
    if gate == "X": return ((0j, 1 + 0j), (1 + 0j, 0j))
    if gate == "Y": return ((0j, -1j), (1j, 0j))
    if gate == "Z": return ((1 + 0j, 0j), (0j, -1 + 0j))
    theta = op["angle"]; c, s = math.cos(theta / 2), math.sin(theta / 2)
    if gate == "RX": return ((c, -1j * s), (-1j * s, c))
    if gate == "RY": return ((c, -s), (s, c))
    if gate == "RZ":
        return ((complex(math.cos(theta / 2), -math.sin(theta / 2)), 0j),
                (0j, complex(math.cos(theta / 2), math.sin(theta / 2))))
    raise ValueError(f"unsupported gate: {gate}")


def simulate_statevector(circuit: Circuit) -> list[complex]:
    if not isinstance(circuit, Circuit): raise TypeError("circuit must be a Circuit")
    state = [0j] * (1 << circuit.num_qubits); state[0] = 1 + 0j
    for op in circuit.operations:
        gate = op["gate"]
        if gate in {"H", "X", "Y", "Z", "RX", "RY", "RZ"}:
            _apply_single(state, op["target"], _matrix(op))
        elif gate == "CX":
            cm, tm = 1 << op["control"], 1 << op["target"]
            for i in range(len(state)):
                if i & cm and not i & tm:
                    j = i | tm; state[i], state[j] = state[j], state[i]
        elif gate == "CZ":
            cm, tm = 1 << op["control"], 1 << op["target"]
            for i in range(len(state)):
                if i & cm and i & tm: state[i] = -state[i]
        else: raise ValueError(f"unsupported gate: {gate}")
    norm = sum(abs(a) ** 2 for a in state)
    if not math.isclose(norm, 1.0, rel_tol=1e-10, abs_tol=1e-10):
        raise ArithmeticError(f"statevector normalization failed: {norm}")
    return state


def _sample_counts(probabilities: list[float], n: int, shots: int, seed: int) -> dict[str, int]:
    rng = random.Random(seed); cumulative = []; total = 0.0
    for p in probabilities:
        total += p; cumulative.append(total)
    cumulative[-1] = 1.0
    counts: dict[str, int] = {}
    for _ in range(shots):
        value = rng.random(); lo, hi = 0, len(cumulative)
        while lo < hi:
            mid = (lo + hi) // 2
            if value < cumulative[mid]: hi = mid
            else: lo = mid + 1
        key = format(min(lo, len(probabilities) - 1), f"0{n}b")
        counts[key] = counts.get(key, 0) + 1
    return dict(sorted(counts.items()))


class StatevectorSimulator:
    backend_id = SIMULATOR_ID
    backend_version = SIMULATOR_VERSION
    execution_kind = "SIMULATION"
    hardware_execution = False

    def run(self, circuit: Circuit, shots: int = 10_000, seed: int = 144) -> dict[str, Any]:
        if isinstance(shots, bool) or not isinstance(shots, int) or not 1 <= shots <= MAX_SHOTS:
            raise ValueError(f"shots must be an integer from 1 to {MAX_SHOTS}")
        if isinstance(seed, bool) or not isinstance(seed, int): raise TypeError("seed must be an integer")
        state = simulate_statevector(circuit)
        probabilities = [abs(a) ** 2 for a in state]
        return {
            "backend_id": self.backend_id, "backend_version": self.backend_version,
            "execution_kind": self.execution_kind, "hardware_execution": False,
            "shots": shots, "seed": seed,
            "counts": _sample_counts(probabilities, circuit.num_qubits, shots, seed),
            "probabilities": {format(i, f"0{circuit.num_qubits}b"): round(p, 12)
                              for i, p in enumerate(probabilities) if p > 1e-15},
            "statevector": [{"real": round(a.real, 15), "imag": round(a.imag, 15)} for a in state],
            "state_norm": sum(abs(a) ** 2 for a in state),
        }


class BackendRegistry:
    def __init__(self) -> None:
        self._backends = {"statevector-simulator": StatevectorSimulator()}

    def available(self) -> list[dict[str, Any]]:
        return [
            {"name": "statevector-simulator", "backend_id": SIMULATOR_ID,
             "execution_kind": "SIMULATION", "available": True, "hardware": False},
            {"name": "quantum-hardware", "backend_id": None, "execution_kind": "HARDWARE",
             "available": False, "hardware": True,
             "reason": "No physical quantum provider is configured."},
        ]

    def get(self, name: str) -> StatevectorSimulator:
        try: return self._backends[name]
        except KeyError as exc: raise ValueError(f"backend is not configured: {name}") from exc


class QuantumBridge:
    def __init__(self, registry: BackendRegistry | None = None) -> None:
        self.registry = registry or BackendRegistry()

    def health(self) -> dict[str, Any]:
        backends = self.registry.available()
        return {"status": "ok", "backends": backends,
                "hardware_ready": any(b["available"] and b["hardware"] for b in backends)}

    def execute(self, circuit: Circuit, backend: str = "statevector-simulator",
                shots: int = 10_000, seed: int = 144) -> dict[str, Any]:
        run = self.registry.get(backend).run(circuit, shots=shots, seed=seed)
        payload = {"schema": SCHEMA, "circuit": circuit.to_dict(), **run}
        payload["circuit_sha256"] = sha256_json(payload["circuit"])
        payload["artifact_sha256"] = sha256_json(payload)
        return payload


def verify_bell_state(result: dict[str, Any], tolerance: float = 1e-10) -> dict[str, Any]:
    if result.get("circuit", {}).get("name") != "bell-state":
        raise ValueError("result is not from the canonical Bell-state circuit")
    if result.get("hardware_execution") is not False:
        raise ValueError("this verifier expects an explicit simulator statevector")
    amplitudes = result.get("statevector", [])
    expected = [
        {"real": 1 / math.sqrt(2), "imag": 0.0}, {"real": 0.0, "imag": 0.0},
        {"real": 0.0, "imag": 0.0}, {"real": 1 / math.sqrt(2), "imag": 0.0},
    ]
    fidelity = abs(sum(
        complex(e["real"], e["imag"]).conjugate() * complex(a["real"], a["imag"])
        for e, a in zip(expected, amplitudes)
    )) ** 2 if len(amplitudes) == 4 else 0.0
    counts = result.get("counts", {}); shots = result.get("shots", 0)
    correlated = counts.get("00", 0) + counts.get("11", 0)
    return {
        "passed": math.isclose(fidelity, 1.0, rel_tol=0.0, abs_tol=tolerance)
                  and shots > 0 and sum(counts.values()) == shots and correlated == shots,
        "statevector_fidelity": fidelity, "correlated_shots": correlated, "shots": shots,
        "correlated_fraction": correlated / shots if shots else 0.0,
        "scope": "Ideal simulator statevector plus sampled Z-basis correlation; not a hardware entanglement certification.",
    }
