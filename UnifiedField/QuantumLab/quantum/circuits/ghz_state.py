"""N-qubit GHZ-state preparation."""
def build(num_qubits: int = 3) -> dict:
    if not isinstance(num_qubits, int) or isinstance(num_qubits, bool) or not 2 <= num_qubits <= 12:
        raise ValueError("GHZ circuit requires 2 to 12 qubits")
    operations = [{"gate": "H", "target": 0}]
    operations.extend({"gate": "CX", "control": 0, "target": target} for target in range(1, num_qubits))
    return {"schema": "heavenzfire.quantum.circuit.v1", "name": f"ghz_{num_qubits}",
            "num_qubits": num_qubits, "operations": operations,
            "metadata": {"family": "entanglement-demo",
                         "expected_ideal_outcomes": ["0" * num_qubits, "1" * num_qubits]}}
