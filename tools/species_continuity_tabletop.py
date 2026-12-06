"""Deterministic, synthetic-only continuity tabletop simulator.

This engine replays explicitly authored shocks and recovery rates. It does not
predict real-world outcomes, compare domains, score populations, or recommend
interventions. All inputs must be explicitly marked synthetic.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import sys
from typing import Any

DOMAINS = {
    "safe-water",
    "food-systems",
    "energy-access",
    "shelter-environment",
    "health-service-continuity",
    "communications-information",
    "ecological-integrity",
    "knowledge-cultural-continuity",
}
SCENARIO_SCHEMA = "heavenzfire.species-continuity.tabletop.v0.1"
ENGINE_VERSION = "0.1.0"
MAX_STEPS = 120
MAX_EVENTS_PER_DOMAIN = 100


def _number(value: Any) -> bool:
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:
        return False


def validate_scenario(scenario: Any) -> list[str]:
    """Return deterministic errors; never execute a partially valid scenario."""
    if not isinstance(scenario, dict):
        return ["scenario must be a JSON object"]
    required = {"schema", "scenario_id", "synthetic", "steps", "domains"}
    errors: list[str] = []
    if set(scenario) != required:
        missing, extra = required - set(scenario), set(scenario) - required
        if missing:
            errors.append(f"missing fields: {', '.join(sorted(missing))}")
        if extra:
            errors.append(f"unknown fields: {', '.join(sorted(extra))}")
    if scenario.get("schema") != SCENARIO_SCHEMA:
        errors.append("unsupported scenario schema")
    scenario_id = scenario.get("scenario_id")
    if not isinstance(scenario_id, str) or not scenario_id.strip() or len(scenario_id) > 80:
        errors.append("scenario_id must be a non-empty string up to 80 characters")
    if scenario.get("synthetic") is not True:
        errors.append("scenario must explicitly set synthetic=true")
    steps = scenario.get("steps")
    if not isinstance(steps, int) or isinstance(steps, bool) or not 1 <= steps <= MAX_STEPS:
        errors.append(f"steps must be an integer from 1 to {MAX_STEPS}")
    domains = scenario.get("domains")
    if not isinstance(domains, dict) or set(domains) != DOMAINS:
        errors.append("domains must contain exactly the eight supported continuity domains")
        return errors
    for name in sorted(DOMAINS):
        item = domains[name]
        prefix = f"domains.{name}"
        if not isinstance(item, dict):
            errors.append(f"{prefix} must be an object")
            continue
        if set(item) != {"initial_level", "baseline_level", "recovery_per_step", "shocks"}:
            errors.append(f"{prefix} must contain only initial_level, baseline_level, recovery_per_step, and shocks")
            continue
        for key in ("initial_level", "baseline_level"):
            value = item[key]
            if not _number(value) or not 0 <= value <= 100:
                errors.append(f"{prefix}.{key} must be a finite number from 0 to 100")
        rate = item["recovery_per_step"]
        if not _number(rate) or not 0 <= rate <= 100:
            errors.append(f"{prefix}.recovery_per_step must be a finite number from 0 to 100")
        shocks = item["shocks"]
        if not isinstance(shocks, list) or len(shocks) > MAX_EVENTS_PER_DOMAIN:
            errors.append(f"{prefix}.shocks must be an array with at most {MAX_EVENTS_PER_DOMAIN} events")
            continue
        for index, shock in enumerate(shocks):
            sp = f"{prefix}.shocks[{index}]"
            if not isinstance(shock, dict) or set(shock) != {"step", "delta"}:
                errors.append(f"{sp} must contain only step and delta")
                continue
            at = shock["step"]
            delta = shock["delta"]
            if not isinstance(at, int) or isinstance(at, bool) or not isinstance(steps, int) or not 0 <= at < steps:
                errors.append(f"{sp}.step must be an integer within the scenario")
            if not _number(delta) or not -100 <= delta <= 100:
                errors.append(f"{sp}.delta must be a finite number from -100 to 100")
    return errors


def run_scenario(scenario: Any) -> dict[str, Any]:
    """Replay a validated synthetic scenario into a deterministic time series."""
    errors = validate_scenario(scenario)
    if errors:
        raise ValueError("; ".join(errors))
    timeline: list[dict[str, Any]] = []
    summaries: dict[str, Any] = {}
    for domain in sorted(DOMAINS):
        config = scenario["domains"][domain]
        level = float(config["initial_level"])
        baseline = float(config["baseline_level"])
        rate = float(config["recovery_per_step"])
        shocks: dict[int, list[float]] = {}
        for shock in config["shocks"]:
            shocks.setdefault(shock["step"], []).append(float(shock["delta"]))
        values: list[float] = []
        for step in range(scenario["steps"]):
            for delta in shocks.get(step, []):
                level = min(100.0, max(0.0, level + delta))
            if step > 0:
                if level < baseline:
                    level = min(baseline, level + rate)
                elif level > baseline:
                    level = max(baseline, level - rate)
            level = round(level, 6)
            values.append(level)
            timeline.append({"step": step, "domain": domain, "illustrative_level": level})
        recovered_step = next((i for i, value in enumerate(values) if i > 0 and values[i - 1] < baseline <= value), None)
        summaries[domain] = {
            "initial_level": values[0],
            "minimum_level": min(values),
            "final_level": values[-1],
            "baseline_level": baseline,
            "recovery_observed_step": recovered_step,
            "steps_below_baseline": sum(value < baseline for value in values),
        }
    return {
        "report_schema": "heavenzfire.species-continuity.tabletop-report.v0.1",
        "engine_version": ENGINE_VERSION,
        "scenario_id": scenario["scenario_id"],
        "synthetic": True,
        "interpretation": (
            "Illustrative scenario replay only. Domain levels are not real measurements, "
            "are not comparable across domains, and are not a population or survival score."
        ),
        "steps": scenario["steps"],
        "domain_summaries": summaries,
        "timeline": sorted(timeline, key=lambda row: (row["step"], row["domain"])),
        "limitations": [
            "Inputs are authored assumptions, not observed conditions.",
            "The model is deterministic and does not estimate probabilities or forecast real events.",
            "Recovery rates and shock sizes are not calibrated to any real service or ecosystem.",
            "No causal, policy, resource-allocation, safety, or intervention recommendation is produced.",
        ],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scenario", type=Path, help="Path to a synthetic tabletop scenario JSON file")
    parser.add_argument("--output", type=Path, help="Write report JSON to this path; default is stdout")
    args = parser.parse_args(argv)
    try:
        scenario = json.loads(args.scenario.read_text(encoding="utf-8"))
        report = run_scenario(scenario)
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    rendered = json.dumps(report, indent=2, sort_keys=True, allow_nan=False) + "\n"
    if args.output:
        args.output.write_text(rendered, encoding="utf-8")
    else:
        sys.stdout.write(rendered)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
