"""Command-line runner for reproducible Hearth-Shield simulations."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

from .engine import Config, monte_carlo, simulate


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", type=Path, default=Path("examples/hearth-shield-baseline.json"))
    parser.add_argument("--trials", type=int, default=64)
    parser.add_argument("--seed", type=int, default=369)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args(argv)
    try:
        raw = json.loads(args.scenario.read_text(encoding="utf-8"))
        config = Config.from_dict(raw)
        result = {
            "schema": "heavenzfire.hearth-shield.experiment.v1",
            "scenario": raw.get("scenario_id", args.scenario.stem),
            "deterministic_run": simulate(config),
            "monte_carlo": monte_carlo(config, trials=args.trials, seed=args.seed),
        }
        payload = json.dumps(result, indent=2, sort_keys=True, allow_nan=False) + "\n"
        if args.output:
            args.output.parent.mkdir(parents=True, exist_ok=True)
            temporary = args.output.with_suffix(args.output.suffix + ".tmp")
            temporary.write_text(payload, encoding="utf-8")
            temporary.replace(args.output)
        else:
            sys.stdout.write(payload)
        return 0
    except (OSError, ValueError, TypeError, KeyError, json.JSONDecodeError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
