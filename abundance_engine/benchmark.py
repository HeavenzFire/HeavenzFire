"""Compare three explicit allocation policies on identical declared inputs."""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import Any, Iterable

from .allocator import Recipient, allocate

SCHEMA = "heavenzfire.abundance-engine.benchmark.v1"


def _finite_number(value: Any, field: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise TypeError(f"{field} must be numeric")
    result = float(value)
    if not math.isfinite(result):
        raise ValueError(f"{field} must be finite")
    return result


def _summarize(policy: str, objective: str, supply: float, recipients: list[Recipient],
               allocations: dict[str, float]) -> dict[str, Any]:
    rows = []
    for item in recipients:
        delivered = min(item.demand, max(0.0, allocations[item.name]))
        service = 1.0 if item.demand == 0 else delivered / item.demand
        rows.append({
            "name": item.name,
            "demand": item.demand,
            "weight": item.weight,
            "allocated": delivered,
            "unmet": item.demand - delivered,
            "service_fraction": service,
        })
    total_demand = sum(item.demand for item in recipients)
    total_allocated = sum(row["allocated"] for row in rows)
    service_rates = [row["service_fraction"] for row in rows if row["demand"] > 0]
    return {
        "policy": policy,
        "objective": objective,
        "total_demand": total_demand,
        "total_allocated": total_allocated,
        "total_unmet": total_demand - total_allocated,
        "unused_supply": max(0.0, supply - total_allocated),
        "coverage_fraction": 1.0 if total_demand == 0 else total_allocated / total_demand,
        "minimum_service_fraction": min(service_rates, default=1.0),
        "maximum_service_fraction": max(service_rates, default=1.0),
        "service_fraction_gap": (
            max(service_rates) - min(service_rates) if service_rates else 0.0
        ),
        "recipients": rows,
    }


def _equal_share_allocations(supply: float, recipients: list[Recipient]) -> dict[str, float]:
    """Equal absolute shares, redistributing supply after demand caps bind."""
    allocations = {item.name: 0.0 for item in recipients}
    active = [item for item in recipients if item.demand > 0]
    remaining = supply
    while active and remaining > 0:
        share = remaining / len(active)
        capped = [item for item in active if item.demand - allocations[item.name] <= share]
        if not capped:
            for item in active:
                allocations[item.name] += share
            break
        for item in capped:
            need = item.demand - allocations[item.name]
            allocations[item.name] += need
            remaining -= need
        capped_names = {item.name for item in capped}
        active = [item for item in active if item.name not in capped_names]
    return allocations


def compare_policies(
    supply: float, recipients: Iterable[Recipient | dict[str, Any]]
) -> dict[str, Any]:
    """Compare three explicit allocation objectives on identical declared inputs.

    Weighted max-min uses each recipient's declared positive weight.
    Proportional-to-demand gives each positive-demand recipient the same
    service fraction. Capped equal-share gives each active recipient the same\n    absolute quantity until its demand cap is reached. No policy is
    universally preferable; policy legitimacy is outside this calculation.
    """
    available = _finite_number(supply, "supply")
    if available < 0:
        raise ValueError("supply must be non-negative")
    normalized = [
        Recipient.from_dict(
            {"name": item.name, "demand": item.demand, "weight": item.weight}
        ) if isinstance(item, Recipient) else Recipient.from_dict(item)
        for item in recipients
    ]
    if not normalized:
        raise ValueError("at least one recipient is required")
    names = [item.name for item in normalized]
    if len(names) != len(set(names)):
        raise ValueError("recipient names must be unique")

    max_min_result = allocate(available, normalized)
    max_min_allocations = {
        row["name"]: row["allocated"] for row in max_min_result["recipients"]
    }

    total_demand = sum(item.demand for item in normalized)
    proportional_fraction = 1.0 if total_demand == 0 else min(1.0, available / total_demand)
    proportional_allocations = {
        item.name: item.demand * proportional_fraction for item in normalized
    }
    equal_share_allocations = _equal_share_allocations(available, normalized)

    return {
        "schema": SCHEMA,
        "supply": available,
        "input_contract": {
            "same_supply_for_both_policies": True,
            "same_recipient_demands_for_both_policies": True,
            "weights_used_only_by_weighted_max_min": True,
            "same_recipient_set_for_all_policies": True,
        },
        "comparisons": [
            _summarize(
                "weighted-max-min-water-filling-v1",
                "Raise weighted allocation levels while respecting demand caps.",
                available, normalized, max_min_allocations,
            ),
            _summarize(
                "proportional-to-demand-v1",
                "Give every positive-demand recipient the same fraction of its demand.",
                available, normalized, proportional_allocations,
            ),
            _summarize(
                "capped-equal-share-v1",
                "Give each active recipient the same absolute quantity until its demand cap is reached.",
                available, normalized, equal_share_allocations,
            ),
        ],
        "interpretation": [
            "The policies encode different fairness objectives; metric differences are trade-offs, not a universal ranking.",
            "The proportional and capped equal-share baselines intentionally ignore allocation weights.",
            "Capped equal-share redistributes remaining supply equally among recipients whose demand caps are not yet reached.",
            "Zero-demand recipients are reported with service_fraction 1.0 and excluded from minimum/maximum service metrics.",
            "Results are conditional on declared inputs and do not establish legal, ethical, or operational suitability.",
        ],
        "limitations": [
            "No transport, storage, time dynamics, substitution, uncertainty, or real-world constraints are modeled.",
            "Inputs are caller-supplied; no field measurements or external data are ingested.",
            "Decision support only; no allocation is executed and no infrastructure is controlled.",
        ],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", required=True, help="Path to scenario JSON")
    parser.add_argument("--output", help="Optional output JSON path")
    args = parser.parse_args()
    scenario = json.loads(Path(args.scenario).read_text(encoding="utf-8"))
    result = compare_policies(scenario.get("supply"), scenario.get("recipients", []))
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
