""""Consent-first, synthetic-only de-escalation tabletop policy engine."""
from __future__ import annotations
import argparse
import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any

SCHEMA = "heavenzfire.deescalation.tabletop.v0.1"
REPORT_SCHEMA = "heavenzfire.deescalation.tabletop-report.v0.1"
MAX_PARTICIPANTS = 8
MAX_SCENARIO_BYTES = 65536
CONSENT_VALUES = {"yes", "no", "withdrawn"}
SYNTHETIC_ID = re.compile("synthetic-[a-z0-9]{1,32}")


def validate_scenario(value: Any) -> list[str]:
    if not isinstance(value, dict):
        return ["scenario must be a JSON object"]
    required = {"schema", "scenario_id", "synthetic", "participants",
                "facilitator_present", "pause_requested",
                "immediate_safety_concern_reported", "out_of_scope_condition_reported",
                "trained_support_available", "resuming_after_pause"}
    errors = []
    if set(value) != required:
        missing, extra = required - set(value), set(value) - required
        if missing:
            errors.append("missing fields: " + ", ".join(sorted(missing)))
        if extra:
            errors.append("unknown fields: " + ", ".join(sorted(extra)))
    if value.get("schema") != SCHEMA:
        errors.append("unsupported scenario schema")
    if not isinstance(value.get("scenario_id"), str) or not SYNTHETIC_ID.fullmatch(value["scenario_id"]):
        errors.append("scenario_id must match the opaque synthetic identifier format")
    if value.get("synthetic") is not True:
        errors.append("scenario must explicitly set synthetic=true")
    bool_fields = ("facilitator_present", "pause_requested", "immediate_safety_concern_reported",
                   "out_of_scope_condition_reported", "trained_support_available", "resuming_after_pause")
    for field in bool_fields:
        if not isinstance(value.get(field), bool):
            errors.append(f"{field} must be a boolean")
    people = value.get("participants")
    if not isinstance(people, list) or not 2 <= len(people) <= MAX_PARTICIPANTS:
        errors.append(f"participants must contain 2 to {MAX_PARTICIPANTS} synthetic participants")
        return errors
    seen = set()
    for i, person in enumerate(people):
        prefix = f"participants[{i}]"
        if not isinstance(person, dict) or set(person) != {"participant_id", "consent", "fresh_consent_after_pause"}:
            errors.append(f"{prefix} must contain only participant_id, consent, and fresh_consent_after_pause")
            continue
        pid, consent, fresh = person.get("participant_id"), person.get("consent"), person.get("fresh_consent_after_pause")
        if not isinstance(pid, str) or not SYNTHETIC_ID.fullmatch(pid) or pid in seen:
            errors.append(f"{prefix}.participant_id must be a unique opaque synthetic identifier")
        else:
            seen.add(pid)
        if not isinstance(consent, str) or consent not in CONSENT_VALUES:
            errors.append(f"{prefix}.consent must be yes, no, or withdrawn")
        if not isinstance(fresh, bool):
            errors.append(f"{prefix}.fresh_consent_after_pause must be a boolean")
        elif not value.get("resuming_after_pause", False) and fresh:
            errors.append(f"{prefix}.fresh_consent_after_pause must be false unless resuming_after_pause=true")
    return errors


def evaluate_scenario(value: Any) -> dict[str, Any]:
    errors = validate_scenario(value)
    if errors:
        raise ValueError("; ".join(errors))
    people = value["participants"]
    consents = [p["consent"] for p in people]
    if value["immediate_safety_concern_reported"]:
        state, actions = "suspend_and_handoff", [
            "Stop the dialogue exercise; do not attempt mediation in this session.",
            "Prioritize immediate safety and involve qualified local support.",
            "If someone may be in immediate danger, seek appropriate local emergency help.",
            "This tool does not contact anyone, assess danger, or replace human judgment."]
    elif value["out_of_scope_condition_reported"]:
        state, actions = "out_of_scope_handoff", [
            "Do not use voluntary dialogue or mediation for this reported scenario.",
            "Stop the exercise and refer the situation to qualified, appropriate local support.",
            "This tool does not investigate, classify, or determine the facts of the report."]
    elif any(c != "yes" for c in consents):
        state, actions = "do_not_start_or_stop", [
            "Do not start, or stop the session if it has begun.",
            "Respect a no or withdrawal without pressure, penalty, or demand for explanation.",
            "Offer a private route to independent support if wanted."]
    elif value["pause_requested"]:
        state, actions = "paused", [
            "Pause the discussion now; do not argue against the request.",
            "Ask whether participants want quiet, space, support, to resume later, or to end.",
            "A later resumption requires fresh, explicit consent from every participant."]
    elif value["resuming_after_pause"] and not all(p["fresh_consent_after_pause"] for p in people):
        state, actions = "paused", [
            "Keep the session paused; fresh consent has not been confirmed by everyone.",
            "Do not resume unless every participant freely confirms consent after the pause.",
            "Anyone may end the session without penalty or explanation."]
    elif not value["facilitator_present"]:
        state, actions = "not_ready", ["Do not begin without an accountable human facilitator."]
    elif not value["trained_support_available"]:
        state, actions = "limited_support", [
            "Keep this as a low-stakes practice exercise only.",
            "Do not use the exercise for active threats, abuse, coercion, or immediate safety concerns.",
            "Arrange qualified support before attempting a real-world facilitated process."]
    else:
        state, actions = "ready_for_voluntary_dialogue", [
            "Confirm the purpose, boundaries, and right to stop at any time.",
            "Use turn-taking, reflective listening, and specific non-accusatory statements.",
            "Offer choices and allow space; do not demand agreement or disclosure.",
            "End or pause if consent changes or a safety concern is reported."]
    return {"report_schema": REPORT_SCHEMA, "scenario_id": value["scenario_id"], "synthetic": True,
            "state": state, "human_decision_required": True, "automated_contact": False,
            "person_risk_score": None, "actions": actions,
            "limitations": ["Synthetic tabletop output only; not a live service or emergency response.",
                "No diagnosis, threat assessment, prediction, surveillance, or person scoring.",
                "Consent and safety flags are explicit inputs, not inferred facts.",
                "No automatic contact, dispatch, enforcement, or intervention."]}


def load_scenario(path: Path) -> Any:
    raw = path.read_text(encoding="utf-8") if path.stat().st_size <= MAX_SCENARIO_BYTES else None
    if raw is None:
        raise ValueError(f"scenario file exceeds {MAX_SCENARIO_BYTES} byte limit")
    depth = 0
    in_string = False
    escaped = False
    for char in raw:
        if in_string:
            if escaped:
                escaped = False
            elif char == "\\\\":
                escaped = True
            elif char == '"':
                in_string = False
        elif char == '"':
            in_string = True
        elif char in "[{":
            depth += 1
            if depth > 64:
                raise ValueError("scenario JSON nesting exceeds the supported limit")
        elif char in "]}":
            depth -= 1
    try:
        return json.loads(raw)
    except RecursionError as exc:
        raise ValueError("scenario JSON nesting exceeds the supported limit") from exc

def write_report_atomic(output_path: Path, rendered: str, input_path: Path) -> None:
    if output_path.resolve() == input_path.resolve():
        raise ValueError("output path must differ from the scenario input path")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    temp_name = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", newline="\n",
                dir=output_path.parent, prefix=f".{output_path.name}.", suffix=".tmp", delete=False) as handle:
            temp_name = handle.name
            handle.write(rendered)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_name, output_path)
        temp_name = None
    finally:
        if temp_name is not None:
            try:
                os.unlink(temp_name)
            except FileNotFoundError:
                pass


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scenario", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    try:
        report = evaluate_scenario(load_scenario(args.scenario))
        rendered = json.dumps(report, indent=2, sort_keys=True) + "\n"
        if args.output:
            write_report_atomic(args.output, rendered, args.scenario)
        else:
            print(rendered, end="")
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        parser.error(str(exc))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
