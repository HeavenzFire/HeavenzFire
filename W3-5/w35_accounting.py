"""Conservative energy accounting; no hardware access or device claims."""
from dataclasses import dataclass, asdict
from math import isfinite, sqrt

class AccountingError(ValueError):
    pass

def _finite_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and isfinite(value)

@dataclass(frozen=True)
class EnergyLedger:
    electrical_in_wh: float = 0.0
    thermal_in_wh: float = 0.0
    optical_in_wh: float = 0.0
    rf_in_wh: float = 0.0
    mechanical_in_wh: float = 0.0
    chemical_in_wh: float = 0.0
    other_in_wh: float = 0.0
    stored_energy_decrease_wh: float = 0.0
    electrical_out_wh: float = 0.0
    thermal_out_wh: float = 0.0
    mechanical_out_wh: float = 0.0
    other_out_wh: float = 0.0
    stored_energy_increase_wh: float = 0.0
    boundary_complete: bool = True

    def validate(self):
        for key, value in asdict(self).items():
            if key == "boundary_complete":
                continue
            if not _finite_number(value) or value < 0:
                raise AccountingError(f"{key} must be a finite non-negative number")
        if not isinstance(self.boundary_complete, bool):
            raise AccountingError("boundary_complete must be boolean")

    @property
    def input_wh(self):
        self.validate()
        return sum(getattr(self, k) for k in (
            "electrical_in_wh", "thermal_in_wh", "optical_in_wh", "rf_in_wh",
            "mechanical_in_wh", "chemical_in_wh", "other_in_wh",
            "stored_energy_decrease_wh"))

    @property
    def output_wh(self):
        self.validate()
        return sum(getattr(self, k) for k in (
            "electrical_out_wh", "thermal_out_wh", "mechanical_out_wh",
            "other_out_wh", "stored_energy_increase_wh"))

    @property
    def net_wh(self):
        return self.output_wh - self.input_wh

def integrate_active_power_wh(samples):
    """Trapezoidal integral of synchronized active-power samples (seconds, watts)."""
    points = list(samples)
    if len(points) < 2:
        raise AccountingError("at least two samples required")
    total = 0.0
    prev_t = prev_p = None
    for t, p in points:
        if not _finite_number(t) or not _finite_number(p) or p < 0:
            raise AccountingError("time and active power must be finite numbers; power non-negative")
        if prev_t is not None:
            if t <= prev_t:
                raise AccountingError("timestamps must be strictly increasing")
            total += (prev_p + p) * 0.5 * (t - prev_t)
        prev_t, prev_p = t, p
    return total / 3600.0

def combined_standard_uncertainty(standard_terms_wh, covariance_terms_wh2=()):
    terms = list(standard_terms_wh)
    covs = list(covariance_terms_wh2)
    if not terms or any(not _finite_number(x) or x < 0 for x in terms):
        raise AccountingError("standard uncertainty terms must be finite non-negative numbers")
    if any(not _finite_number(x) for x in covs):
        raise AccountingError("covariance terms must be finite numbers")
    variance = sum(x*x for x in terms) + 2.0 * sum(covs)
    if not isfinite(variance) or variance < -1e-15:
        raise AccountingError("combined variance invalid; review covariance terms")
    return sqrt(max(0.0, variance))

def adjudicate(ledger, standard_uncertainty_wh, coverage_factor=2.0):
    ledger.validate()
    net = ledger.net_wh
    if not ledger.boundary_complete:
        return {"status":"ABSTAIN", "net_wh":net, "expanded_uncertainty_wh":None,
                "lower_wh":None, "upper_wh":None, "reason":"system boundary incomplete"}
    if not _finite_number(standard_uncertainty_wh) or standard_uncertainty_wh < 0:
        raise AccountingError("standard uncertainty must be finite and non-negative")
    if not _finite_number(coverage_factor) or coverage_factor <= 0:
        raise AccountingError("coverage factor must be finite and positive")
    expanded = standard_uncertainty_wh * coverage_factor
    lower, upper = net - expanded, net + expanded
    if lower > 0:
        status, reason = "POSITIVE_BALANCE_OBSERVED", "lower bound > 0; audit boundary and independently replicate"
    elif upper < 0:
        status, reason = "ENERGY_DEFICIT", "upper bound < 0 for tested condition and boundary"
    else:
        status, reason = "INCONCLUSIVE", "uncertainty interval includes zero"
    return {"status":status, "net_wh":net, "expanded_uncertainty_wh":expanded,
            "lower_wh":lower, "upper_wh":upper, "reason":reason}
