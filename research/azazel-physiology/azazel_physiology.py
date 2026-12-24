"""Minimal research-only physiology kernel.

All quantities use documented units. This is not clinically validated and must
not be used for diagnosis, treatment, dosing, or individual health decisions.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from math import isfinite
from typing import Dict


@dataclass(frozen=True)
class Circulation:
    heart_rate_bpm: float
    stroke_volume_ml: float
    systemic_vascular_resistance_mmhg_min_per_l: float

    @property
    def cardiac_output_l_min(self) -> float:
        return self.heart_rate_bpm * self.stroke_volume_ml / 1000.0

    @property
    def mean_arterial_pressure_mmhg(self) -> float:
        return self.cardiac_output_l_min * self.systemic_vascular_resistance_mmhg_min_per_l


@dataclass(frozen=True)
class Respiration:
    tidal_volume_l: float
    dead_space_l: float
    frequency_per_min: float
    hemoglobin_g_dl: float
    arterial_saturation: float
    arterial_po2_mmhg: float

    @property
    def alveolar_ventilation_l_min(self) -> float:
        return (self.tidal_volume_l - self.dead_space_l) * self.frequency_per_min

    @property
    def arterial_oxygen_content_ml_dl(self) -> float:
        return (1.34 * self.hemoglobin_g_dl * self.arterial_saturation
                + 0.003 * self.arterial_po2_mmhg)


@dataclass(frozen=True)
class HormoneParameters:
    secretion_amount_per_min: float
    clearance_per_min: float
    dissociation_concentration: float


def hormone_derivative(concentration: float, p: HormoneParameters) -> float:
    """dH/dt; concentration unit/min, with secretion in concentration/min."""
    return p.secretion_amount_per_min - p.clearance_per_min * concentration


def receptor_occupancy(concentration: float, kd: float) -> float:
    if concentration < 0 or kd <= 0:
        raise ValueError("concentration must be >= 0 and Kd must be > 0")
    return concentration / (kd + concentration)


@dataclass(frozen=True)
class ImmuneParameters:
    growth_per_min: float
    carrying_capacity: float
    pathogen_stimulation_per_min: float
    clearance_per_min: float


def immune_derivative(population: float, pathogen_burden: float,
                      p: ImmuneParameters) -> float:
    """Simplified population abstraction; not an immunological clinical model."""
    if population < 0 or pathogen_burden < 0 or p.carrying_capacity <= 0:
        raise ValueError("populations must be nonnegative; capacity must be positive")
    return (p.growth_per_min * population * (1 - population / p.carrying_capacity)
            + p.pathogen_stimulation_per_min * pathogen_burden
            - p.clearance_per_min * population)


@dataclass(frozen=True)
class MetabolicFluxes:
    substrate_input_mmol_min: float
    tissue_uptake_mmol_min: float
    hepatic_output_mmol_min: float


def substrate_derivative(flux: MetabolicFluxes) -> float:
    """Whole-pool amount derivative in mmol/min."""
    return (flux.substrate_input_mmol_min + flux.hepatic_output_mmol_min
            - flux.tissue_uptake_mmol_min)


@dataclass(frozen=True)
class NeuronParameters:
    capacitance_nf: float
    conductances_ns: Dict[str, float]
    reversal_potentials_mv: Dict[str, float]


def membrane_voltage_derivative_mv_per_ms(
    voltage_mv: float, external_current_na: float, p: NeuronParameters
) -> float:
    """Conductance model: C dV/dt = Iext - sum(g*(V-E)); nA/nF = V/ms."""
    if p.capacitance_nf <= 0:
        raise ValueError("capacitance must be positive")
    if set(p.conductances_ns) != set(p.reversal_potentials_mv):
        raise ValueError("each conductance needs a matching reversal potential")
    ionic_current_na = sum(
        g * (voltage_mv - p.reversal_potentials_mv[name]) / 1000.0
        for name, g in p.conductances_ns.items()
    )
    return (external_current_na - ionic_current_na) / p.capacitance_nf


def homeostatic_pid(error: float, integral_error: float, error_rate: float,
                    kp: float, ki: float, kd: float,
                    lower: float, upper: float) -> float:
    if lower > upper:
        raise ValueError("lower bound must not exceed upper bound")
    raw = kp * error + ki * integral_error + kd * error_rate
    return min(upper, max(lower, raw))


@dataclass
class PBPKCompartment:
    """Perfusion-limited research compartment.

    amount_umol, volume_l, flow_l_min, arterial_concentration_umol_l,
    clearance_l_min. The concentration is amount / volume.
    """
    name: str
    amount_umol: float
    volume_l: float
    flow_l_min: float
    arterial_concentration_umol_l: float
    clearance_l_min: float = 0.0

    @property
    def concentration_umol_l(self) -> float:
        if self.volume_l <= 0:
            raise ValueError("compartment volume must be positive")
        return self.amount_umol / self.volume_l

    def amount_derivative_umol_min(self) -> float:
        if self.amount_umol < 0 or self.flow_l_min < 0 or self.clearance_l_min < 0:
            raise ValueError("amount, flow, and clearance must be nonnegative")
        if self.volume_l <= 0:
            raise ValueError("compartment volume must be positive")
        return (self.flow_l_min *
                (self.arterial_concentration_umol_l - self.concentration_umol_l)
                - self.clearance_l_min * self.concentration_umol_l)


@dataclass
class ResearchState:
    """Named state registry for multiscale coupling; values retain caller units."""
    values: Dict[str, float] = field(default_factory=dict)
    evidence_status: str = "SPECIFIED"

    def validate(self) -> None:
        for key, value in self.values.items():
            if not isfinite(value):
                raise ValueError(f"non-finite state variable: {key}")


def euler_step(value: float, derivative: float, dt: float) -> float:
    """Explicit Euler helper; caller must establish stability and units."""
    if dt <= 0 or not isfinite(dt):
        raise ValueError("dt must be finite and positive")
    result = value + derivative * dt
    if not isfinite(result):
        raise ValueError("integration produced a non-finite value")
    return result
