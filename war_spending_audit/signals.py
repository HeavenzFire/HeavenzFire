"""Additional incentive-pattern signals that remain evidence-qualified."""
from __future__ import annotations

from typing import Any, Iterable

from .core import _source_is_valid, incentive_signals as _base_signals


def incentive_signals(records: Iterable[dict[str, Any]], *,
                      concentration_threshold: float = 0.5,
                      district_spread_minimum: int = 3) -> list[dict[str, str]]:
    items = list(records)
    flags = _base_signals(items, concentration_threshold=concentration_threshold,
                          district_spread_minimum=district_spread_minimum)
    for item in items:
        if not _source_is_valid(item.get("source")):
            continue
        subject = str(item.get("program_id", "unknown"))
        if item.get("conflict_of_interest_indicator") is True:
            flags.append({
                "signal": "CONFLICT_OF_INTEREST_REVIEW",
                "subject": subject,
                "meaning": "reported conflict indicator; verify disclosures, recusals, dates and governing rules",
            })
        benefit_share, cost_share = item.get("benefit_share"), item.get("cost_share")
        if (isinstance(benefit_share, (int, float)) and isinstance(cost_share, (int, float))
                and 0 <= benefit_share <= 1 and 0 <= cost_share <= 1
                and benefit_share >= concentration_threshold
                and cost_share <= 1 - concentration_threshold):
            flags.append({
                "signal": "CONCENTRATED_BENEFITS_DIFFUSE_COSTS",
                "subject": subject,
                "meaning": "reported benefit share is concentrated while cost share is diffuse; verify denominator, population and fiscal scope",
            })
    return flags
