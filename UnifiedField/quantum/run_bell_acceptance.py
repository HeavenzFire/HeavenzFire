"""Run and attest Bell-state correlation and CHSH checks on local Qiskit Aer."""
from __future__ import annotations

import json
import math
from pathlib import Path

from qiskit import QuantumCircuit
from qiskit.quantum_info import Statevector

from bridge.api import SovereignQuantumBridge


SHOTS = 4096
CHSH_SHOTS = 8192
SEED = 144
BELL_PREPARATION = {
    "qubits": 2,
    "operations": [
        {"gate": "h", "qubits": [0]},
        {"gate": "cx", "qubits": [0, 1]},
    ],
}


def correlation(counts: dict[str, int]) -> float:
    total = sum(counts.values())
    if total <= 0:
        raise ValueError("No measurement shots were returned.")
    return sum((1.0 if bits[-1] == bits[-2] else -1.0) * n for bits, n in counts.items()) / total


def chsh_measure(bridge: SovereignQuantumBridge, a_x_basis: bool, bob_ry_angle: float) -> tuple[float, dict[str, int]]:
    operations = list(BELL_PREPARATION["operations"])
    if a_x_basis:
        operations.append({"gate": "h", "qubits": [0]})
    operations.append({"gate": "ry", "qubits": [1], "angle": bob_ry_angle})
    compiled = bridge.compile({"qubits": 2, "operations": operations})
    payload = bridge.execute(compiled, shots=CHSH_SHOTS)
    return correlation(payload["counts"]), payload["counts"]


def main() -> int:
    bridge = SovereignQuantumBridge(seed=SEED)
    z_payload = bridge.execute(bridge.compile(BELL_PREPARATION), shots=SHOTS)

    x_definition = {
        "qubits": 2,
        "operations": BELL_PREPARATION["operations"] + [
            {"gate": "h", "qubits": [0]},
            {"gate": "h", "qubits": [1]},
        ],
    }
    x_payload = bridge.execute(bridge.compile(x_definition), shots=SHOTS)

    # CHSH settings: A0=Z, A1=X; B0=(Z+X)/sqrt(2), B1=(Z-X)/sqrt(2).
    e00, c00 = chsh_measure(bridge, False, -math.pi / 4)
    e01, c01 = chsh_measure(bridge, False, math.pi / 4)
    e10, c10 = chsh_measure(bridge, True, -math.pi / 4)
    e11, c11 = chsh_measure(bridge, True, math.pi / 4)
    chsh_s = e00 + e01 + e10 - e11
    tsirelson_bound = 2.0 * math.sqrt(2.0)

    state_circuit = QuantumCircuit(2)
    state_circuit.h(0)
    state_circuit.cx(0, 1)
    state = Statevector.from_instruction(state_circuit)
    state_norm = float(sum(abs(amplitude) ** 2 for amplitude in state.data))

    e_zz = correlation(z_payload["counts"])
    e_xx = correlation(x_payload["counts"])
    witness = abs(e_zz) + abs(e_xx)
    record = {
        "schema_version": "heavenzfire.quantum.bell-acceptance.v1",
        "experiment": "Bell Phi+ correlations, entanglement witness, and CHSH bound",
        "backend": bridge.health(),
        "seed": SEED,
        "shots_per_basis": SHOTS,
        "chsh_shots_per_setting": CHSH_SHOTS,
        "physical_quantum_hardware": False,
        "statevector_norm": state_norm,
        "z_basis": {"counts": z_payload["counts"], "correlation_zz": e_zz},
        "x_basis": {"counts": x_payload["counts"], "correlation_xx": e_xx},
        "entanglement_witness": {
            "definition": "|E(ZZ)| + |E(XX)|",
            "observed": witness,
            "separable_state_upper_bound": 1.0,
        },
        "chsh": {
            "settings": "A0=Z, A1=X, B0=(Z+X)/sqrt(2), B1=(Z-X)/sqrt(2)",
            "correlations": {"E00": e00, "E01": e01, "E10": e10, "E11": e11},
            "S": chsh_s,
            "local_hidden_variable_bound": 2.0,
            "tsirelson_bound": tsirelson_bound,
            "finite_shot_upper_tolerance": 0.05,
            "counts": {"00": c00, "01": c01, "10": c10, "11": c11},
        },
        "checks": {
            "statevector_normalized": math.isclose(state_norm, 1.0, rel_tol=0.0, abs_tol=1e-12),
            "z_basis_correlated": e_zz > 0.95,
            "x_basis_correlated": e_xx > 0.95,
            "entanglement_witness_exceeds_separable_bound": witness > 1.0,
            "chsh_violates_local_bound": chsh_s > 2.0,
            "chsh_within_tsirelson_bound_plus_sampling_tolerance": chsh_s <= tsirelson_bound + 0.05,
            "shot_counts_conserved": (
                sum(z_payload["counts"].values()) == SHOTS
                and sum(x_payload["counts"].values()) == SHOTS
                and all(sum(c.values()) == CHSH_SHOTS for c in (c00, c01, c10, c11))
            ),
        },
        "execution": {
            "z_basis_execution_time_ns": z_payload["execution_time_ns"],
            "x_basis_execution_time_ns": x_payload["execution_time_ns"],
        },
        "limitations": [
            "This is a local Qiskit Aer simulation on classical hardware.",
            "It is not a physical QPU run or a quantum-network experiment.",
            "The entanglement witness and CHSH violation validate this simulated circuit only.",
            "Finite-shot CHSH estimates can fluctuate around the exact Tsirelson bound.",
            "No 144 Hz coherence or zero-error physical claim is made.",
        ],
    }
    record["checks"]["all_passed"] = all(record["checks"].values())
    bridge.attest(record)

    output = Path(__file__).resolve().parent / "reports" / "bell-acceptance-report.json"
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(record, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(json.dumps({
        "report": str(output),
        "checks": record["checks"],
        "chsh_S": chsh_s,
        "tsirelson_bound": tsirelson_bound,
        "provenance_hash": record["provenance_hash"],
    }, indent=2))
    return 0 if record["checks"]["all_passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
