"""Small parameterized hardware-efficient variational ansatz."""
import math


def build(parameters: list[float]) -> dict:
    if not isinstance(parameters, list) or not 1 <= len(parameters) <= 12:
        raise ValueError("parameters must be a list of 1 to 12 angles")
    if any(not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(value)
           for value in parameters):
        raise ValueError("all variational parameters must be finite numbers")
    operations = [{"gate": "RY", "target": qubit, "angle": float(angle)}
                  for qubit, angle in enumerate(parameters)]
    operations.extend({"gate": "CX", "control": control, "target": control + 1}
                      for control in range(len(parameters) - 1))
    return {"schema": "heavenzfire.quantum.circuit.v1", "name": "variational_linear_ansatz",
            "num_qubits": len(parameters), "operations": operations,
            "metadata": {"family": "variational", "ansatz": "RY-linear-CX"}}
