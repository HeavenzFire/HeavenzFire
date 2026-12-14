"""Deterministic, local-first home automation planning engine.

This module produces proposed commands only. Physical actuation belongs to a
separate, explicitly authorized adapter and is deliberately not implemented here.
"""
from __future__ import annotations
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Iterable, Mapping
import hashlib
import json

class RuleValidationError(ValueError):
    """A rule, scene, or schedule is malformed or outside policy."""

@dataclass(frozen=True)
class InterlockState:
    emergency_stop: bool = False
    occupancy_known: bool = True
    temperature_c: float | None = None
    temperature_min_c: float = 5.0
    temperature_max_c: float = 35.0
    device_online: bool = True
    config_trusted: bool = True

    def failures(self) -> tuple[str, ...]:
        failures: list[str] = []
        if self.emergency_stop: failures.append("emergency_stop")
        if not self.occupancy_known: failures.append("occupancy_unknown")
        if self.temperature_c is not None and not (self.temperature_min_c <= self.temperature_c <= self.temperature_max_c):
            failures.append("temperature_out_of_bounds")
        if not self.device_online: failures.append("device_offline")
        if not self.config_trusted: failures.append("configuration_untrusted")
        return tuple(failures)

@dataclass(frozen=True)
class PlannedAction:
    device_id: str
    command: str
    value: Any

@dataclass(frozen=True)
class ExecutionPlan:
    accepted: bool
    actions: tuple[PlannedAction, ...] = ()
    blocked_by: tuple[str, ...] = ()
    reason: str = ""
    evidence_id: str = ""
    requires_human_authorization: bool = True
    physical_actuation_performed: bool = False

@dataclass
class RuleEngine:
    """Evaluate rules deterministically against an event and local state."""
    allowed_devices: frozenset[str]
    allowed_commands: frozenset[str] = frozenset({"turn_on", "turn_off", "set_level", "set_target"})
    _last_fired: dict[str, datetime] = field(default_factory=dict)

    def _validate_action(self, action: Mapping[str, Any]) -> PlannedAction:
        device, command = action.get("device_id"), action.get("command")
        if not isinstance(device, str) or device not in self.allowed_devices:
            raise RuleValidationError("device is not in the local allowlist")
        if command not in self.allowed_commands:
            raise RuleValidationError("command is not allowlisted")
        if "value" not in action:
            raise RuleValidationError("action value is required")
        value = action["value"]
        if command == "set_level" and (isinstance(value, bool) or not isinstance(value, (int, float)) or not 0 <= value <= 100):
            raise RuleValidationError("set_level must be between 0 and 100")
        return PlannedAction(device, command, value)

    @staticmethod
    def _matches(conditions: Iterable[Mapping[str, Any]], state: Mapping[str, Any]) -> bool:
        for condition in conditions:
            key, op, expected = condition.get("key"), condition.get("op"), condition.get("value")
            if not isinstance(key, str) or key not in state: return False
            actual = state[key]
            try:
                if op == "eq": ok = actual == expected
                elif op == "ne": ok = actual != expected
                elif op == "gt": ok = actual > expected
                elif op == "gte": ok = actual >= expected
                elif op == "lt": ok = actual < expected
                elif op == "lte": ok = actual <= expected
                elif op == "in": ok = actual in expected
                else: raise RuleValidationError(f"unsupported condition operator: {op}")
            except TypeError:
                return False
            if not ok: return False
        return True

    def evaluate(self, event: Mapping[str, Any], state: Mapping[str, Any],
                 rules: Iterable[Mapping[str, Any]], interlocks: InterlockState,
                 now: datetime | None = None) -> tuple[ExecutionPlan, ...]:
        now = now or datetime.now(timezone.utc)
        if now.tzinfo is None: raise RuleValidationError("now must be timezone-aware")
        plans = []
        ordered = sorted(rules, key=lambda r: (-int(r.get("priority", 0)), str(r.get("id", ""))))
        for rule in ordered:
            rule_id = rule.get("id")
            if not isinstance(rule_id, str) or not rule_id: raise RuleValidationError("every rule requires a stable id")
            if rule.get("enabled", True) is not True or rule.get("trigger") != event.get("type"): continue
            cooldown = float(rule.get("cooldown_seconds", 0))
            if cooldown < 0: raise RuleValidationError("cooldown cannot be negative")
            last = self._last_fired.get(rule_id)
            if last is not None and (now - last).total_seconds() < cooldown: continue
            if not self._matches(rule.get("conditions", ()), state): continue
            actions = tuple(self._validate_action(a) for a in rule.get("actions", ()))
            if not actions: continue
            plan = self._make_plan(rule_id, actions, interlocks.failures())
            plans.append(plan)
            if plan.accepted: self._last_fired[rule_id] = now
        return tuple(plans)

    def plan_scene(self, scene: Mapping[str, Any], interlocks: InterlockState) -> ExecutionPlan:
        scene_id = scene.get("id")
        if not isinstance(scene_id, str) or not scene_id: raise RuleValidationError("scene requires a stable id")
        actions = tuple(self._validate_action(a) for a in scene.get("actions", ()))
        if not actions: raise RuleValidationError("scene must contain at least one action")
        return self._make_plan(f"scene:{scene_id}", actions, interlocks.failures())

    @staticmethod
    def _make_plan(source: str, actions: tuple[PlannedAction, ...], failures: tuple[str, ...]) -> ExecutionPlan:
        payload = {"source": source, "actions": [a.__dict__ for a in actions], "blocked_by": failures}
        digest = hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str).encode()).hexdigest()
        return ExecutionPlan(accepted=not failures, actions=actions if not failures else (),
            blocked_by=failures, reason="planned; awaiting authorized adapter" if not failures else "safety interlock blocked plan",
            evidence_id=digest)

def schedule_is_due(schedule: Mapping[str, Any], now: datetime, last_fired_date: str | None = None) -> bool:
    """Check daily local wall-clock time; caller supplies timezone-aware local now."""
    if now.tzinfo is None: raise RuleValidationError("schedule evaluation requires timezone-aware datetime")
    if schedule.get("enabled", True) is not True: return False
    try: hour, minute = (int(x) for x in str(schedule["at"]).split(":"))
    except (KeyError, ValueError): raise RuleValidationError("schedule at must be HH:MM") from None
    if not (0 <= hour <= 23 and 0 <= minute <= 59): raise RuleValidationError("schedule at must be valid HH:MM")
    return now.hour == hour and now.minute == minute and last_fired_date != now.date().isoformat()
