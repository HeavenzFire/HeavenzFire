"""CLI entry point: python -m quantum_bridge."""
import argparse
import json
import sys
from . import QuantumBridge, bell_state_circuit, ghz_state_circuit, verify_bell_state


def main() -> int:
    parser = argparse.ArgumentParser(description="HeavenzFire local quantum circuit bridge")
    sub = parser.add_subparsers(dest="command", required=True)
    health = sub.add_parser("health")
    bell = sub.add_parser("bell")
    bell.add_argument("--shots", type=int, default=10_000)
    bell.add_argument("--seed", type=int, default=144)
    bell.add_argument("--backend", choices=("statevector-simulator", "qiskit-aer"), default="statevector-simulator")
    ghz = sub.add_parser("ghz")
    ghz.add_argument("--qubits", type=int, default=3)
    ghz.add_argument("--shots", type=int, default=10_000)
    ghz.add_argument("--seed", type=int, default=144)
    ghz.add_argument("--backend", choices=("statevector-simulator", "qiskit-aer"), default="statevector-simulator")
    args = parser.parse_args()
    bridge = QuantumBridge()
    if args.command == "health":
        output = bridge.health()
    elif args.command == "bell":
        output = bridge.execute(
            bell_state_circuit(), backend=args.backend, shots=args.shots, seed=args.seed
        )
        if output.get("statevector") is not None:
            output["verification"] = verify_bell_state(output)
        else:
            output["verification_scope"] = (
                "Qiskit Aer sampled simulator result. Use the X/Z and CHSH acceptance "
                "suite for entanglement-witness checks; this output is not hardware evidence."
            )
    else:
        output = bridge.execute(
            ghz_state_circuit(args.qubits), backend=args.backend, shots=args.shots, seed=args.seed
        )
    json.dump(output, sys.stdout, indent=2, sort_keys=True)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
