"""Reproducible uncertainty and policy-sensitivity analysis for the Abundance Engine."""
from __future__ import annotations

import math
import random
import statistics
from typing import Any

from .allocator import Recipient, allocate

SCHEMA = "heavenzfire.abundance-engine.uncertainty.v1"
_MAX_SAMPLES = 100_000


def _finite_number(value: Any, field: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise TypeError(f"{field} must be numeric")
    result = float(value)
    if not math.isfinite(result):
        raise ValueError(f"{field} must be finite")
    return result


def _relative_range(value: Any, field: str) -> float:
    result = _finite_number(value, field)
    if result < 0 or result >= 1:
        raise ValueError(f"{field} must be in [0, 1)")
    return result


def _quantile(values: list[float], probability: float) -> float:
    ordered = sorted(values)
    if len(ordered) == 1:
        return ordered[0]
    position = (len(ordered) - 1) * probability
    lower = math.floor(position)
    upper = math.ceil(position)
    fraction = position - lower
    return ordered[lower] * (1.0 - fraction) + ordered[upper] * fraction


def analyze_uncertainty(
    scenario: dict[str, Any], samples: int = 1000, seed: int = 0
) -> dict[str, Any]:
    """Run seeded independent-uniform perturbations around declared inputs.

    Relative ranges are symmetric around nominal values. This is a conditional
    sensitivity experiment, not an empirical probability forecast.
    """
    if not isinstance(scenario, dict):
        raise TypeError("scenario must be an object")
    if isinstance(samples, bool) or not isinstance(samples, int):
        raise TypeError("samples must be an integer")
    if samples < 1 or samples > _MAX_SAMPLES:
        raise ValueError(f"samples must be between 1 and {_MAX_SAMPLES}")
    if isinstance(seed, bool) or not isinstance(seed, int):
        raise TypeError("seed must be an integer")

    supply = _finite_number(scenario.get("supply"), "supply")
    if supply < 0:
        raise ValueError("supply must be non-negative")
    raw_recipients = scenario.get("recipients")
    if not isinstance(raw_recipients, list) or not raw_recipients:
        raise ValueError("recipients must be a non-empty list")
    recipients = [Recipient.from_dict(item) for item in raw_recipients]
    names = [item.name for item in recipients]
    if len(names) != len(set(names)):
        raise ValueError("recipient names must be unique")

    uncertainty = scenario.get("uncertainty", {})
    if not isinstance(uncertainty, dict):
        raise TypeError("uncertainty must be an object")
    supply_relative = _relative_range(
        uncertainty.get("supply_relative", 0.0), "uncertainty.supply_relative"
    )
    demand_relative = _relative_range(
        uncertainty.get("demand_relative", 0.0), "uncertainty.demand_relative"
    )
    weight_relative = _relative_range(
        uncertainty.get("weight_relative", 0.0), "uncertainty.weight_relative"
    )

    # Validate the nominal case before sampling and establish the stable names.
    nominal = allocate(supply, recipients)
    stable_recipients = sorted(recipients, key=lambda item: item.name)
    rng = random.Random(seed)
    allocation_samples = {name: [] for name in names}
    unmet_samples = {name: [] for name in names}
    service_samples = {name: [] for name in names}
    total_unmet_samples: list[float] = []
    coverage_samples: list[float] = []
    total_allocated_samples: list[float] = []

    for _ in range(samples):
        sampled_supply = rng.uniform(
            supply * (1.0 - supply_relative), supply * (1.0 + supply_relative)
        )
        sampled_recipients = []
        for item in stable_recipients:
            sampled_demand = rng.uniform(
                item.demand * (1.0 - demand_relative),
                item.demand * (1.0 + demand_relative),
            )
            sampled_weight = rng.uniform(
                item.weight * (1.0 - weight_relative),
                item.weight * (1.0 + weight_relative),
            )
            sampled_recipients.append(
                {"name": item.name, "demand": sampled_demand, "weight": sampled_weight}
            )
        result = allocate(sampled_supply, sampled_recipients)
        total_unmet_samples.append(result["total_unmet"])
        coverage_samples.append(result["coverage_fraction"])
        total_allocated_samples.append(result["total_allocated"])
        for row in result["recipients"]:
            name = row["name"]
            allocation_samples[name].append(row["allocated"])
            unmet_samples[name].append(row["unmet"])
            service_samples[name].append(row["service_fraction"])

    recipient_results = []
    for item in recipients:
        allocated = allocation_samples[item.name]
        unmet = unmet_samples[item.name]
        service = service_samples[item.name]
        recipient_results.append({
            "name": item.name,
            "nominal_demand": item.demand,
            "nominal_weight": item.weight,
            "mean_allocated": statistics.fmean(allocated),
            "allocation_stddev": statistics.pstdev(allocated),
            "allocation_p05": _quantile(allocated, 0.05),
            "allocation_p50": _quantile(allocated, 0.50),
            "allocation_p95": _quantile(allocated, 0.95),
            "mean_unmet": statistics.fmean(unmet),
            "probability_fully_served_in_model": sum(
                value >= 1.0 - 1e-12 for value in service
            ) / samples,
            "mean_service_fraction": statistics.fmean(service),
        })

    return {
        "schema": SCHEMA,
        "method": "seeded-independent-uniform-relative-perturbation",
        "samples": samples,
        "seed": seed,
        "nominal_result": nominal,
        "system": {
            "mean_allocated": statistics.fmean(total_allocated_samples),
            "mean_unmet": statistics.fmean(total_unmet_samples),
            "unmet_p05": _quantile(total_unmet_samples, 0.05),
            "unmet_p50": _quantile(total_unmet_samples, 0.50),
            "unmet_p95": _quantile(total_unmet_samples, 0.95),
            "mean_coverage_fraction": statistics.fmean(coverage_samples),
            "coverage_p05": _quantile(coverage_samples, 0.05),
            "coverage_p50": _quantile(coverage_samples, 0.50),
            "coverage_p95": _quantile(coverage_samples, 0.95),
        },
        "recipients": recipient_results,
        "assumptions": {
            "supply_relative": supply_relative,
            "demand_relative": demand_relative,
            "weight_relative": weight_relative,
            "sampling": "Independent uniform draws within symmetric relative bounds.",
            "weight_interpretation": "Weight perturbation is a policy-sensitivity stress test, not measurement uncertainty.",
        },
        "limitations": [
            "Modeled frequencies are conditional on the declared ranges, independent-uniform sampling, and seed; they are not empirical probabilities or forecasts.",
            "Correlations between supply, demand, and recipients are not modeled.",
            "No sensor calibration, provenance validation, temporal dynamics, transport, storage, or infrastructure control is included.",
            "The allocator remains decision support; human review is required before any consequential use.",
        ],
    }
