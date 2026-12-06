"""Consent-first, synthetic-only de-escalation tabletop policy engine.

Training aid for voluntary dialogue boundaries. Not a crisis service, risk
classifier, mediator, emergency dispatcher, or clinical/legal advice source.
It never contacts people or services.
"""
from __future__ import annotations
import argparse
import json
from pathlib import Path
from typing import Any

SCHEMA = "heavenzfire.deescalation.tabletop.v0.1"
REPORT_SCHEMA = "heavenzfire.deescalation.tabletop-report.v0.1"
MAX_PARTICIPANTS = 8
CONSENT_VALUES = {"yes", "no", "withdrawn"}


def validate_scenario(value: Any) -> list[str]:
    """Return stable validation errors; real-world records are not accepted."""
    if not isinstance(value, dict):
        return ["scenario must be a JSON object"]
    required = {
        "schema", "scenario_id", "synthetic", "participants",
        "facilitator_present", "pause_requested",
        "immediate_safety_concern_reported", "trained_support_available",
    }
    errors: list[str] = []
    if set(value) != required:
        missing, extra = required - set(value), set(value) - required
        if missing:
            errors.append("missing fields: " + ", ".join(sorted(missing)))
        if extra:
            errors.append("unknown fields: " + ", ".join(sorted(extra)))
    if value.get("schema") != SCHEMA:
        errors.append("unsupported scenario schema")
    scenario_id = value.get("scenario_id")
    if not isinstance(scenario_id, str) or not scenario_id.strip() or len(scenario_id) > 80:
        errors.append("scenario_id must be a non-empty string up to 80 characters")
    if value.get("synthetic") is not True:
        errors.append("scenario must explicitly set synthetic=true")
    for field in (
        "facilitator_present", "pause_requested",
        "immediate_safety_concern_reported", "trained_support_available",
    ):
        if not isinstance(value.get(field), bool):
            errors.append(f"{field} must be a boolean")
    participants = value.get("participants")
    if not isinstance(participants, list) or not 2 <= len(participants) <= MAX_PARTICIPANTS:
        errors.append(f"participants must contain 2 to {MAX_PARTICIPANTS} synthetic participants")
        return errors
    seen: set[str] = set()
    for index, participant in enumerate(participants):
        prefix = f"participants[{index}]"
        if not isinstance(participant, dict) or set(participant) != {"participant_id", "consent"}:
            errors.append(f"{prefix} must contain only participant_id and consent")
            continue
        participant_id = participant.get("participant_id")
        if (not isinstance(participant_id, str) or not participant_id.startswith("synthetic-")
                or len(participant_id) > 40 or participant_id in seen):
            errors.append(f"{prefix}.participant_id must be a unique synthetic identifier")
        else:
            seen.add(participant_id)
        consent = participant.get("consent")
        if not isinstance(consent, str) or consent not in CONSENT_VALUES:
            errors.append(f"{prefix}.consent must be yes, no, or withdrawn")
    return errors


def evaluate_scenario(value: Any) -> dict[str, Any]:
    """Apply fixed consent and safety gates; never infer a person's risk."""
    errors = validate_scenario(value)
    if errors:
        raise ValueError("; ".join(errors))
    consents = [person["consent"] for person in value["participants"]]
    if value["immediate_safety_concern_reported"]:
        state = "suspend_and_handoff"
        actions = [
            "Stop the dialogue exercise; do not attempt mediation in this session.",
            "Prioritize immediate safety and involve qualified local support.",
            "If someone may be in immediate danger, seek appropriate local emergency help.",
            "This tool does not contact anyone, assess danger, or replace human judgment.",
        ]
    elif any(consent != "yes" for consent in consents):
        state = "do_not_start_or_stop"
        actions = [
            "Do not start, or stop the session if it has begun.",
            "Respect a no or withdrawal without pressure, penalty, or demand for explanation.",
            "Offer a private route to independent support if wanted.",
        ]
    elif value["pause_requested"]:
        state = "paused"
        actions = [
            "Pause the discussion now; do not argue against the request.",
            "Ask whether participants want quiet, space, support, to resume later, or to end.",
            "Resume only after every participant freely confirms consent again.",
        ]
    elif not value["facilitator_present"]:
        state = "not_ready"
        actions = [
            "Do not begin the facilitated dialogue without an accountable human facilitator.",
            "Arrange an appropriate facilitator or end the exercise.",
        ]
    elif not value["trained_support_available"]:
        state = "limited_support"
        actions = [
            "Keep this as a low-stakes practice exercise only.",
            "Do not use the exercise for active threats, abuse, coercion, or immediate safety concerns.",
            "Arrange qualified support before attempting a real-world facilitated process.",
        ]
    else:
        state = "ready_for_voluntary_dialogue"
        actions = [
            "Confirm the purpose, boundaries, and right to stop at any time.",
            "Use turn-taking, reflective listening, and specific non-accusatory statements.",
            "Offer choices and allow space; do not demand agreement or disclosure.",
            "End or pause if consent changes or a safety concern is reported.",
        ]
    return {
        "report_schema": REPORT_SCHEMA,
        "scenario_id": value["scenario_id"],
        "synthetic": True,
        "state": state,
        "human_decision_required": True,
        "automated_contact": False,
        "person_risk_score": None,
        "actions": actions,
        "limitations": [
            "Synthetic tabletop output only; not a live service or emergency response.",
            "No diagnosis, threat assessment, prediction, surveillance, or person scoring.",
            "Consent and safety flags are explicitly supplied inputs, not inferred facts.",
            "No automatic contact, dispatch, enforcement, or intervention occurs.",
            "Use qualified local professionals for real-world cases beyond a voluntary practice exercise.",
        ],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scenario", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    try:
        scenario = json.loads(args.scenario.read_text(encoding="utf-8"))
        report = evaluate_scenario(scenario)
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        parser.error(str(exc))
    rendered = json.dumps(report, indent=2, sort_keys=True) + "\n"
    if args.output:
        args.output.write_text(rendered, encoding="utf-8")
    else:
        print(rendered, end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
