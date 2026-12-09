"""CLI entry point: python -m quantum_bridge."""
import argparse
import json
import sys
from . import QuantumBridge, bell_state_circuit, ghz_state_circuit, verify_bell_state
from .core import sha256_json


def main() -> int:
    parser = argparse.ArgumentParser(description="HeavenzFire local quantum circuit bridge")
    sub = parser.add_subparsers(dest="command", required=True)
    health = sub.add_parser("health")
    bell = sub.add_parser("bell")
    bell.add_argument("--shots", type=int, default=10_000)
    bell.add_argument("--seed", type=int, default=144)
    bell.add_argument("--backend", choices=("statevector-emulator", "qiskit-aer"), default="statevector-emulator")
    ghz = sub.add_parser("ghz")
    ghz.add_argument("--qubits", type=int, default=3)
    ghz.add_argument("--shots", type=int, default=10_000)
    ghz.add_argument("--seed", type=int, default=144)
    ghz.add_argument("--backend", choices=("statevector-emulator", "qiskit-aer"), default="statevector-emulator")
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
                "Qiskit Aer sampled emulator result. Use the X/Z and CHSH acceptance "
                "suite for entanglement-witness checks; this output is not hardware evidence."
            )
        unsigned = {key: value for key, value in output.items() if key != "artifact_sha256"}
        output["artifact_sha256"] = sha256_json(unsigned)
    else:
        output = bridge.execute(
            ghz_state_circuit(args.qubits), backend=args.backend, shots=args.shots, seed=args.seed
        )
    json.dump(output, sys.stdout, indent=2, sort_keys=True)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
