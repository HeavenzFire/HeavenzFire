"""Toy PBPK arithmetic for classroom mass-balance demonstrations only."""


def illustrative_compartment_step(amount: float, inflow: float, outflow: float,
                                  dt: float = 1.0) -> float:
    """Return one explicit-Euler amount update in arbitrary units.

    This deliberately omits physiology, binding, metabolism, transport,
    parameter estimation and clinical calibration. Never use for dosing.
    """
    values = (amount, inflow, outflow, dt)
    if any(not isinstance(x, (int, float)) for x in values):
        raise TypeError("all inputs must be numeric")
    if amount < 0 or inflow < 0 or outflow < 0 or dt <= 0:
        raise ValueError("amount/flows must be nonnegative and dt positive")
    updated = amount + (inflow - outflow) * dt
    if updated < 0:
        raise ValueError("step would produce negative amount; reduce dt or outflow")
    return updated
