"""Command-line runner for Abundance Engine supply-frontier scenarios."""
import argparse
import json
from pathlib import Path
from .allocator import run_supply_sweep

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", required=True, help="Path to scenario JSON")
    parser.add_argument("--output", help="Optional path for result JSON")
    args = parser.parse_args()
    result = run_supply_sweep(json.loads(Path(args.scenario).read_text(encoding="utf-8")))
    rendered = json.dumps(result, indent=2, sort_keys=True, allow_nan=False) + "\n"
    if args.output:
        target = Path(args.output)
        target.parent.mkdir(parents=True, exist_ok=True)
        temporary = target.with_suffix(target.suffix + ".tmp")
        temporary.write_text(rendered, encoding="utf-8")
        temporary.replace(target)
    print(rendered, end="")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
