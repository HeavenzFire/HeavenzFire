"""Pure, offline mining-economics calculations. No network or mining operations."""
from __future__ import annotations

import math


def _finite_nonnegative(name: str, value: float) -> float:
    value = float(value)
    if not math.isfinite(value) or value < 0:
        raise ValueError(f"{name} must be finite and >= 0")
    return value


def system_efficiency_hs_per_w(hashrate_hs: float, wall_w: float) -> float:
    """Whole-system efficiency: local H/s divided by complete-device wall watts."""
    h = _finite_nonnegative("hashrate_hs", hashrate_hs)
    w = _finite_nonnegative("wall_w", wall_w)
    if w == 0:
        raise ValueError("wall_w must be > 0")
    return h / w


def marginal_efficiency_hs_per_w(hashrate_hs: float, wall_on_w: float, wall_idle_w: float) -> float:
    """Marginal efficiency: local H/s divided by matched incremental wall watts."""
    h = _finite_nonnegative("hashrate_hs", hashrate_hs)
    on = _finite_nonnegative("wall_on_w", wall_on_w)
    idle = _finite_nonnegative("wall_idle_w", wall_idle_w)
    delta = on - idle
    if delta <= 0:
        raise ValueError("wall_on_w must exceed matched wall_idle_w")
    return h / delta


def daily_electricity_cost_usd(delta_wall_w: float, tariff_usd_per_kwh: float) -> float:
    watts = _finite_nonnegative("delta_wall_w", delta_wall_w)
    tariff = _finite_nonnegative("tariff_usd_per_kwh", tariff_usd_per_kwh)
    return watts * 24.0 / 1000.0 * tariff


def daily_net_usd(
    gross_revenue_usd_day: float,
    pool_fee_fraction: float,
    delta_wall_w: float,
    tariff_usd_per_kwh: float,
    other_daily_cost_usd: float = 0.0,
) -> float:
    gross = _finite_nonnegative("gross_revenue_usd_day", gross_revenue_usd_day)
    fee = float(pool_fee_fraction)
    if not math.isfinite(fee) or not 0 <= fee < 1:
        raise ValueError("pool_fee_fraction must be finite and in [0, 1)")
    other = _finite_nonnegative("other_daily_cost_usd", other_daily_cost_usd)
    return gross * (1.0 - fee) - daily_electricity_cost_usd(delta_wall_w, tariff_usd_per_kwh) - other


def break_even_efficiency_hs_per_w(
    tariff_usd_per_kwh: float,
    gross_revenue_usd_per_hs_day: float,
    pool_fee_fraction: float,
    hashrate_hs: float,
    other_daily_cost_usd: float = 0.0,
) -> float:
    """Marginal H/s/W threshold; revenue rate is gross USD per (H/s) per day.

    Assumes revenue scales linearly with hashrate for the modeled interval.
    Raises ValueError when non-electricity costs consume all modeled revenue.
    """
    tariff = _finite_nonnegative("tariff_usd_per_kwh", tariff_usd_per_kwh)
    rate = _finite_nonnegative("gross_revenue_usd_per_hs_day", gross_revenue_usd_per_hs_day)
    fee = float(pool_fee_fraction)
    if not math.isfinite(fee) or not 0 <= fee < 1:
        raise ValueError("pool_fee_fraction must be finite and in [0, 1)")
    h = _finite_nonnegative("hashrate_hs", hashrate_hs)
    other = _finite_nonnegative("other_daily_cost_usd", other_daily_cost_usd)
    if h == 0:
        raise ValueError("hashrate_hs must be > 0")
    net_revenue_per_hs_day = rate * (1.0 - fee) - other / h
    if net_revenue_per_hs_day <= 0:
        raise ValueError("non-electricity costs leave no positive revenue to cover electricity")
    return 0.024 * tariff / net_revenue_per_hs_day
