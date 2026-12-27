"""Deterministic weighted max-min allocation and supply-frontier analysis."""
from __future__ import annotations

from dataclasses import dataclass
import math
from typing import Any, Iterable

SCHEMA = "heavenzfire.abundance-engine.result.v1"


def _number(value: Any, field: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise TypeError(f"{field} must be numeric")
    result = float(value)
    if not math.isfinite(result):
        raise ValueError(f"{field} must be finite")
    return result


@dataclass(frozen=True)
class Recipient:
    name: str
    demand: float
    weight: float = 1.0

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "Recipient":
        if not isinstance(raw, dict):
            raise TypeError("each recipient must be an object")
        name = raw.get("name")
        if not isinstance(name, str) or not name.strip():
            raise ValueError("recipient name must be a non-empty string")
        demand = _number(raw.get("demand"), "recipient.demand")
        weight = _number(raw.get("weight", 1.0), "recipient.weight")
        if demand < 0 or weight <= 0:
            raise ValueError("demand must be non-negative and weight must be positive")
        if not math.isfinite(demand / weight):
            raise ValueError("recipient demand-to-weight ratio must be finite")
        return cls(name.strip(), demand, weight)


def allocate(supply: float, recipients: Iterable[Recipient | dict[str, Any]]) -> dict[str, Any]:
    """Allocate one fungible resource using weighted max-min water filling."""
    available = _number(supply, "supply")
    if available < 0:
        raise ValueError("supply must be non-negative")

    normalized = []
    for item in recipients:
        raw = (
            {"name": item.name, "demand": item.demand, "weight": item.weight}
            if isinstance(item, Recipient)
            else item
        )
        normalized.append(Recipient.from_dict(raw))

    names = [item.name for item in normalized]
    if len(names) != len(set(names)):
        raise ValueError("recipient names must be unique")
    if not normalized:
        raise ValueError("at least one recipient is required")

    total_demand = sum(item.demand for item in normalized)
    if not math.isfinite(total_demand):
        raise ValueError("total recipient demand must be finite")

    allocations = {item.name: 0.0 for item in normalized}
    active = list(normalized)
    remaining = min(available, total_demand)
    level = 0.0

    while active and remaining > 0.0:
        weight_sum = sum(item.weight for item in active)
        if not math.isfinite(weight_sum):
            raise ValueError("sum of active recipient weights must be finite")
        next_level = min(item.demand / item.weight for item in active)
        increment_to_cap = max(0.0, next_level - level)
        cost = increment_to_cap * weight_sum

        if remaining >= cost:
            for item in active:
                allocations[item.name] += increment_to_cap * item.weight
            remaining = max(0.0, remaining - cost)
            level = next_level
            active = [
                item for item in active
                if item.demand / item.weight > next_level
            ]
        else:
            increment = remaining / weight_sum
            for item in active:
                allocations[item.name] += increment * item.weight
            remaining = 0.0

    rows = []
    for item in normalized:
        delivered = min(item.demand, max(0.0, allocations[item.name]))
        unmet = item.demand - delivered
        rows.append({
            "name": item.name,
            "demand": item.demand,
            "weight": item.weight,
            "allocated": delivered,
            "unmet": unmet,
            "service_fraction": 1.0 if item.demand == 0 else delivered / item.demand,
        })

    total_allocated = sum(row["allocated"] for row in rows)
    total_unmet = sum(row["unmet"] for row in rows)
    return {
        "schema": SCHEMA,
        "policy": "weighted-max-min-water-filling-v1",
        "supply": available,
        "total_demand": total_demand,
        "total_allocated": total_allocated,
        "total_unmet": total_unmet,
        "unused_supply": max(0.0, available - total_allocated),
        "coverage_fraction": 1.0 if total_demand == 0 else total_allocated / total_demand,
        "recipients": rows,
    }


def run_supply_sweep(scenario: dict[str, Any]) -> dict[str, Any]:
    """Evaluate one demand profile across explicitly declared supply multipliers."""
    if not isinstance(scenario, dict):
        raise TypeError("scenario must be an object")
    resource = scenario.get("resource", "unspecified resource")
    if not isinstance(resource, str) or not resource.strip():
        raise ValueError("resource must be a non-empty string")
    base_supply = _number(scenario.get("supply"), "supply")
    if base_supply < 0:
        raise ValueError("supply must be non-negative")
    recipients = scenario.get("recipients")
    if not isinstance(recipients, list):
        raise TypeError("recipients must be a list")
    multipliers = scenario.get("supply_multipliers", [0.25, 0.5, 0.75, 1.0, 1.25, 1.5])
    if not isinstance(multipliers, list) or not multipliers:
        raise ValueError("supply_multipliers must be a non-empty list")
    levels = [_number(value, "supply_multiplier") for value in multipliers]
    if any(value < 0 for value in levels):
        raise ValueError("supply multipliers must be non-negative")

    results = []
    for multiplier in levels:
        sampled_supply = base_supply * multiplier
        if not math.isfinite(sampled_supply):
            raise ValueError("supply multiplied by a supply multiplier must be finite")
        result = allocate(sampled_supply, recipients)
        results.append({
            "supply_multiplier": multiplier,
            "supply": result["supply"],
            "total_demand": result["total_demand"],
            "total_allocated": result["total_allocated"],
            "total_unmet": result["total_unmet"],
            "unused_supply": result["unused_supply"],
            "coverage_fraction": result["coverage_fraction"],
            "recipients": result["recipients"],
        })

    return {
        "schema": SCHEMA,
        "model": "single-resource-weighted-max-min-supply-frontier",
        "resource": resource.strip(),
        "base_supply": base_supply,
        "results": results,
        "limitations": [
            "Inputs are operator-supplied and retain their stated units; no sensor data is ingested.",
            "One fungible resource is modeled; network transport, time, storage, prices, and substitution are out of scope.",
            "Weights encode declared allocation priority and are not a moral or legal priority determination.",
            "Decision support only; no allocations are executed and no infrastructure is controlled.",
        ],
    }
