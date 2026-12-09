"""Two-qubit Bell-state preparation."""
def build() -> dict:
    return {"schema": "heavenzfire.quantum.circuit.v1", "name": "bell_state",
            "num_qubits": 2,
            "operations": [{"gate": "H", "target": 0},
                           {"gate": "CX", "control": 0, "target": 1}],
            "metadata": {"family": "entanglement-demo", "expected_ideal_outcomes": ["00", "11"]}}
