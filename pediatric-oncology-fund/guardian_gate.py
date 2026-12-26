"""Fail-closed, non-operational pediatric guardian action gate.

This module contains policy checks only. It has no network, storage, identity,
payment, messaging, or deployment integration. All committed switches remain OFF.
"""
from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
import json
from pathlib import Path
from typing import Callable, Mapping, Any


SCHEMA = "heavenzfire.pediatric-guardian-switches.v1"
SWITCH_NAMES = (
    "guardian_service_enabled",
    "guardian_read_enabled",
    "guardian_contact_enabled",
    "payment_execution_enabled",
    "public_communications_enabled",
)


class GuardianAction(str, Enum):
    READ = "READ"
    CONTACT = "CONTACT"
    PAYMENT = "PAYMENT"
    PUBLICATION = "PUBLICATION"


@dataclass(frozen=True)
class GuardianSwitches:
    guardian_service_enabled: bool = False
    guardian_read_enabled: bool = False
    guardian_contact_enabled: bool = False
    payment_execution_enabled: bool = False
    public_communications_enabled: bool = False
    config_valid: bool = False
    config_reason: str = "CONFIG_MISSING"

    @classmethod
    def off(cls, reason: str) -> "GuardianSwitches":
        return cls(config_valid=False, config_reason=reason)


@dataclass(frozen=True)
class GuardianDecision:
    action: str
    allowed: bool
    reason_code: str
    config_valid: bool


def _reject_duplicate_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate configuration key")
        result[key] = value
    return result


def parse_switches(raw: Any) -> GuardianSwitches:
    """Parse a complete, exact-schema mapping; every error resolves to all-OFF."""
    if isinstance(raw, (str, bytes, bytearray)):
        try:
            raw = json.loads(raw, object_pairs_hook=_reject_duplicate_keys)
        except (ValueError, TypeError, UnicodeDecodeError):
            return GuardianSwitches.off("CONFIG_MALFORMED")
    if not isinstance(raw, Mapping):
        return GuardianSwitches.off("CONFIG_MISSING_OR_NOT_OBJECT")
    if raw.get("schema") != SCHEMA:
        return GuardianSwitches.off("CONFIG_SCHEMA_INVALID")
    expected = {"schema", *SWITCH_NAMES}
    if set(raw.keys()) != expected:
        return GuardianSwitches.off("CONFIG_FIELDS_INCOMPLETE_OR_UNKNOWN")
    values = [raw.get(name) for name in SWITCH_NAMES]
    if any(type(value) is not bool for value in values):
        return GuardianSwitches.off("CONFIG_SWITCH_TYPE_INVALID")
    return GuardianSwitches(
        **{name: raw[name] for name in SWITCH_NAMES},
        config_valid=True,
        config_reason="CONFIG_VALID",
    )


def load_switches(path: str | Path) -> GuardianSwitches:
    """Load JSON without environment overrides; missing/unreadable files stay OFF."""
    try:
        raw = Path(path).read_text(encoding="utf-8")
    except (OSError, TypeError, ValueError):
        return GuardianSwitches.off("CONFIG_MISSING_OR_UNREADABLE")
    return parse_switches(raw)


def authorize_guardian_action(
    switches: GuardianSwitches,
    action: GuardianAction | str,
    *,
    guardian_authorized: bool = False,
    guardian_consent_confirmed: bool = False,
) -> GuardianDecision:
    """Evaluate a proposed action; consent and authorization are explicit gates."""
    try:
        selected = GuardianAction(action)
    except (TypeError, ValueError):
        return GuardianDecision(str(action), False, "ACTION_UNKNOWN", switches.config_valid)

    if not switches.config_valid:
        return GuardianDecision(selected.value, False, switches.config_reason, False)
    if not guardian_authorized:
        return GuardianDecision(selected.value, False, "GUARDIAN_AUTHORIZATION_REQUIRED", True)
    if not guardian_consent_confirmed:
        return GuardianDecision(selected.value, False, "GUARDIAN_CONSENT_REQUIRED", True)
    if not switches.guardian_service_enabled:
        return GuardianDecision(selected.value, False, "GUARDIAN_SERVICE_OFF", True)

    enabled = {
        GuardianAction.READ: switches.guardian_read_enabled,
        GuardianAction.CONTACT: switches.guardian_contact_enabled,
        GuardianAction.PAYMENT: switches.payment_execution_enabled,
        GuardianAction.PUBLICATION: switches.public_communications_enabled,
    }[selected]
    if not enabled:
        return GuardianDecision(selected.value, False, "ACTION_SWITCH_OFF", True)
    return GuardianDecision(selected.value, True, "POLICY_ALLOWED_NO_ACTION_PERFORMED", True)


def run_guarded_action(
    switches: GuardianSwitches,
    action: GuardianAction | str,
    action_callback: Callable[[], Any],
    *,
    guardian_authorized: bool = False,
    guardian_consent_confirmed: bool = False,
) -> tuple[GuardianDecision, Any | None]:
    """Call a supplied action only after every gate passes; OFF means no callback."""
    decision = authorize_guardian_action(
        switches,
        action,
        guardian_authorized=guardian_authorized,
        guardian_consent_confirmed=guardian_consent_confirmed,
    )
    if not decision.allowed:
        return decision, None
    return decision, action_callback()
