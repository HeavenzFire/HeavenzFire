"""Fail-closed motion authorization primitives; no hardware I/O lives here."""
from __future__ import annotations
from dataclasses import dataclass
from math import isfinite
from typing import Sequence

@dataclass(frozen=True)
class JointLimit:
    name: str
    lower: float
    upper: float
    max_velocity: float
    max_effort: float
    def __post_init__(self):
        values = (self.lower, self.upper, self.max_velocity, self.max_effort)
        if not self.name or not all(isfinite(v) for v in values): raise ValueError("joint limits must be named and finite")
        if self.lower >= self.upper or self.max_velocity <= 0 or self.max_effort <= 0: raise ValueError("invalid joint limit range")

@dataclass(frozen=True)
class JointSample:
    position: float
    velocity: float
    effort: float

@dataclass(frozen=True)
class MotionRequest:
    positions: tuple[float, ...]
    velocities: tuple[float, ...]
    efforts: tuple[float, ...]
    operator_authorized: bool
    simulation_only: bool = True

@dataclass(frozen=True)
class GateResult:
    allowed: bool
    reason: str

class SafetyGate:
    """Independent fail-closed gate. E-stop starts latched on every boot."""
    def __init__(self, limits: Sequence[JointLimit], watchdog_timeout_s: float = 0.25):
        if not limits or watchdog_timeout_s <= 0 or not isfinite(watchdog_timeout_s): raise ValueError("limits and positive finite watchdog timeout required")
        self._limits = tuple(limits)
        if len({x.name for x in self._limits}) != len(self._limits): raise ValueError("joint names must be unique")
        self._watchdog_timeout_s = watchdog_timeout_s
        self._estop_latched = True
        self._fault = "boot_requires_operator_reset"
        self._last_state_time = None
    @property
    def estop_latched(self): return self._estop_latched
    @property
    def fault(self): return self._fault
    def emergency_stop(self, reason="operator_estop"):
        self._estop_latched = True
        self._fault = reason or "operator_estop"
    def observe_state(self, samples: Sequence[JointSample], now_s: float) -> GateResult:
        if not isfinite(now_s) or len(samples) != len(self._limits):
            self.emergency_stop("invalid_joint_state"); return GateResult(False, "invalid_joint_state")
        for limit, sample in zip(self._limits, samples):
            values = (sample.position, sample.velocity, sample.effort)
            if not all(isfinite(v) for v in values):
                self.emergency_stop("non_finite_joint_state"); return GateResult(False, "non_finite_joint_state")
            if not limit.lower <= sample.position <= limit.upper:
                self.emergency_stop("joint_position_limit"); return GateResult(False, "joint_position_limit")
            if abs(sample.velocity) > limit.max_velocity or abs(sample.effort) > limit.max_effort:
                self.emergency_stop("joint_rate_or_effort_limit"); return GateResult(False, "joint_rate_or_effort_limit")
        self._last_state_time = now_s
        return GateResult(True, "state_valid")
    def reset(self, *, operator_authorized: bool, physical_estop_released: bool, state_valid: bool) -> GateResult:
        if not (operator_authorized and physical_estop_released and state_valid): return GateResult(False, "reset_conditions_not_met")
        if self._last_state_time is None: return GateResult(False, "no_valid_joint_state")
        self._estop_latched = False; self._fault = None
        return GateResult(True, "reset_complete")
    def authorize(self, request: MotionRequest, *, now_s: float) -> GateResult:
        if self._estop_latched: return GateResult(False, "estop_latched")
        if self._fault is not None: return GateResult(False, "fault_latched")
        if not request.simulation_only: return GateResult(False, "physical_actuation_disabled_in_iot15")
        if not request.operator_authorized: return GateResult(False, "operator_authorization_required")
        if self._last_state_time is None or not isfinite(now_s):
            self.emergency_stop("missing_or_invalid_watchdog_clock"); return GateResult(False, "missing_or_invalid_watchdog_clock")
        age = now_s - self._last_state_time
        if age < 0 or age > self._watchdog_timeout_s:
            self.emergency_stop("joint_state_watchdog_expired"); return GateResult(False, "joint_state_watchdog_expired")
        n = len(self._limits)
        if not (len(request.positions) == len(request.velocities) == len(request.efforts) == n): return GateResult(False, "joint_vector_length_mismatch")
        for limit, p, v, e in zip(self._limits, request.positions, request.velocities, request.efforts):
            if not all(isfinite(x) for x in (p, v, e)): return GateResult(False, "non_finite_command")
            if not limit.lower <= p <= limit.upper: return GateResult(False, "command_position_limit")
            if abs(v) > limit.max_velocity or abs(e) > limit.max_effort: return GateResult(False, "command_velocity_or_effort_limit")
        return GateResult(True, "simulation_command_authorized")
