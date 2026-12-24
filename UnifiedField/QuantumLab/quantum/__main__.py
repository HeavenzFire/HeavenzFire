"""Command-line entry point: python -m quantum [health|bell|ghz]."""
import argparse
import json

from .bridge.api import health
from .circuits.bell_state import build as bell
from .circuits.ghz_state import build as ghz
from .experiments.experiment_runner import run_experiment


def main() -> int:
    parser = argparse.ArgumentParser(description="HeavenzFire Quantum Bridge")
    parser.add_argument("command", choices=("health", "bell", "ghz"))
    parser.add_argument("--shots", type=int, default=1024)
    parser.add_argument("--seed", type=int, default=369)
    parser.add_argument("--qubits", type=int, default=3)
    parser.add_argument("--output", default=None)
    args = parser.parse_args()
    if args.command == "health":
        result = health()
    else:
        circuit = bell() if args.command == "bell" else ghz(args.qubits)
        result = run_experiment(circuit, shots=args.shots, seed=args.seed, output_dir=args.output)
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0 if args.command == "health" and result["ok"] or args.command != "health" and result["verification"]["valid"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
