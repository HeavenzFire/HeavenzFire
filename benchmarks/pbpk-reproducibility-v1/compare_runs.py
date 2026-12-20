#!/usr/bin/env python3
"""Compare repeated PBPK JSON outputs against predeclared absolute tolerances.

This checks repeatability only; it does not validate model biology.
"""
import argparse
import json
import math
from pathlib import Path


def _finite_number(value):
    return not isinstance(value, bool) and isinstance(value, (int, float)) and math.isfinite(value)


def load(path):
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    metrics = data.get("metrics")
    if not isinstance(metrics, dict) or not metrics:
        raise ValueError(f"{path}: metrics must be a non-empty object")
    for key, value in metrics.items():
        if not isinstance(key, str) or not _finite_number(value):
            raise ValueError(f"{path}: metric {key!r} must be a finite number")
    return metrics


def compare(reference, candidate, tolerances):
    if not isinstance(reference, dict) or not isinstance(candidate, dict):
        raise ValueError("reference and candidate must be metric objects")
    if not isinstance(tolerances, dict):
        raise ValueError("tolerances must be an object")
    if set(reference) != set(candidate):
        return {"pass": False, "reason": "metric-key-mismatch"}
    for label, metrics in (("reference", reference), ("candidate", candidate)):
        for key, value in metrics.items():
            if not isinstance(key, str) or not _finite_number(value):
                raise ValueError(f"{label} metric {key!r} must be a finite number")

    results = {}
    for key in sorted(reference):
        if key not in tolerances:
            raise ValueError(f"missing predeclared tolerance for {key}")
        tolerance = tolerances[key]
        if not _finite_number(tolerance) or tolerance < 0:
            raise ValueError(f"invalid tolerance for {key}")
        delta = abs(float(reference[key]) - float(candidate[key]))
        results[key] = {"absolute_delta": delta, "tolerance": tolerance, "pass": delta <= tolerance}
    return {"pass": all(item["pass"] for item in results.values()), "metrics": results}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("reference")
    parser.add_argument("candidate")
    parser.add_argument("--tolerances", required=True, help="JSON object mapping metric to absolute tolerance")
    args = parser.parse_args()
    tolerances = json.loads(args.tolerances)
    result = compare(load(args.reference), load(args.candidate), tolerances)
    print(json.dumps(result, sort_keys=True, separators=(",", ":")))
    raise SystemExit(0 if result["pass"] else 1)


if __name__ == "__main__":
    main()
