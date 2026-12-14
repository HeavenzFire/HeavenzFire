"""Fail-closed validator for generalized Species Continuity assessment records.

This module validates record shape and cross-field policy only. It does not
verify source truth, calculate resilience scores, or authorize interventions.
"""
from __future__ import annotations

from datetime import date, datetime
import math
import re
from typing import Any

SCHEMA = "heavenzfire.species-continuity.assessment.v0.1"
DOMAINS = {
    "safe-water",
    "food-systems",
    "energy-access",
    "shelter-environment",
    "health-service-continuity",
    "communications-information",
    "ecological-integrity",
    "knowledge-cultural-continuity",
}
EVIDENCE = {"observed", "reported", "estimated", "synthetic", "unknown"}
CONFIDENCE = {"high", "medium", "low", "unknown"}
CLASSIFICATIONS = {"synthetic", "public-source", "permissioned-community"}
PERMISSIONS = {"not_applicable", "granted", "pending", "withdrawn"}
PUBLICATION = {"draft", "approved"}
REVIEW = {"unreviewed", "reviewed", "rejected"}
GEO_LEVELS = {"country", "admin1", "multi_region", "ecoregion"}
_COUNTRY_CODE = re.compile(r"^[A-Z]{2}$")


def _is_nonempty_string(value: Any, maximum: int) -> bool:
    return isinstance(value, str) and bool(value.strip()) and len(value) <= maximum


def _one_of(value: Any, choices: set[str]) -> bool:
    """Membership check that treats arrays/objects as invalid rather than raising."""
    return isinstance(value, str) and value in choices


def _is_datetime(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return False
    return parsed.tzinfo is not None and parsed.utcoffset() is not None


def _is_date(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    try:
        date.fromisoformat(value)
        return True
    except ValueError:
        return False


def validate_assessment(record: Any) -> list[str]:
    """Return deterministic validation errors; an empty list means contract-valid."""
    errors: list[str] = []
    required = {
        "schema", "assessment_id", "created_at", "scope", "assessment_window",
        "data_classification", "permission_status", "publication_status",
        "review_status", "domain_observations",
    }
    optional = {"limitations"}
    if not isinstance(record, dict):
        return ["assessment must be a JSON object"]
    missing, extra = required - set(record), set(record) - required - optional
    if missing:
        errors.append(f"missing fields: {', '.join(sorted(missing))}")
    if extra:
        errors.append(f"unknown fields: {', '.join(sorted(extra))}")
    if record.get("schema") != SCHEMA:
        errors.append("unsupported schema")
    if not _is_nonempty_string(record.get("assessment_id"), 64) or not re.fullmatch(
        r"[a-zA-Z0-9][a-zA-Z0-9._-]{2,63}", record.get("assessment_id", "")
    ):
        errors.append("assessment_id must be 3-64 safe identifier characters")
    if not _is_datetime(record.get("created_at")):
        errors.append("created_at must be an ISO-8601 datetime with timezone")

    scope = record.get("scope")
    if not isinstance(scope, dict):
        errors.append("scope must be an object")
    else:
        if set(scope) != {"geographic_level", "label", "country_codes"}:
            errors.append("scope must contain only geographic_level, label, and country_codes")
        if not _one_of(scope.get("geographic_level"), GEO_LEVELS):
            errors.append("scope.geographic_level is unsupported")
        if not _is_nonempty_string(scope.get("label"), 120):
            errors.append("scope.label must be a non-empty generalized label")
        codes = scope.get("country_codes")
        if (not isinstance(codes, list) or not codes
                or any(not isinstance(code, str) or not _COUNTRY_CODE.fullmatch(code) for code in codes)
                or len(codes) != len(set(codes) if isinstance(codes, list) else [])):
            errors.append("scope.country_codes must be unique uppercase two-letter codes")

    window = record.get("assessment_window")
    if not isinstance(window, dict) or set(window) != {"start_date", "end_date"}:
        errors.append("assessment_window must contain only start_date and end_date")
    elif not _is_date(window.get("start_date")) or not _is_date(window.get("end_date")):
        errors.append("assessment_window dates must use YYYY-MM-DD")
    elif date.fromisoformat(window["start_date"]) > date.fromisoformat(window["end_date"]):
        errors.append("assessment_window.start_date must not follow end_date")

    classification = record.get("data_classification")
    permission = record.get("permission_status")
    publication = record.get("publication_status")
    review = record.get("review_status")
    if not _one_of(classification, CLASSIFICATIONS):
        errors.append("data_classification is unsupported")
    if not _one_of(permission, PERMISSIONS):
        errors.append("permission_status is unsupported")
    if not _one_of(publication, PUBLICATION):
        errors.append("publication_status is unsupported")
    if not _one_of(review, REVIEW):
        errors.append("review_status is unsupported")

    if _one_of(classification, {"synthetic", "public-source"}) and permission != "not_applicable":
        errors.append("synthetic and public-source records require permission_status=not_applicable")
    if classification == "permissioned-community" and not _one_of(permission, {"granted", "pending", "withdrawn"}):
        errors.append("permissioned-community records require an explicit permission state")
    if publication == "approved" and review != "reviewed":
        errors.append("publication approval requires review_status=reviewed")
    if publication == "approved" and _one_of(permission, {"pending", "withdrawn"}):
        errors.append("pending or withdrawn permission cannot be approved for publication")
    if classification == "synthetic" and publication == "approved":
        errors.append("synthetic records must remain draft")

    observations = record.get("domain_observations")
    if not isinstance(observations, list) or not observations:
        errors.append("domain_observations must be a non-empty array")
    else:
        allowed = {
            "domain", "metric", "value", "unit", "method", "observed_at",
            "evidence_status", "evidence_reference", "confidence", "coverage_note",
        }
        for index, item in enumerate(observations):
            prefix = f"domain_observations[{index}]"
            if not isinstance(item, dict):
                errors.append(f"{prefix} must be an object")
                continue
            item_required = allowed - {"coverage_note"}
            if item_required - set(item):
                errors.append(f"{prefix} is missing required fields")
            if set(item) - allowed:
                errors.append(f"{prefix} contains unknown fields")
            if not _one_of(item.get("domain"), DOMAINS):
                errors.append(f"{prefix}.domain is unsupported")
            if not _is_nonempty_string(item.get("metric"), 100):
                errors.append(f"{prefix}.metric must be a non-empty string up to 100 characters")
            value = item.get("value")
            if value is not None and (
                isinstance(value, bool) or not isinstance(value, (int, float))
                or not math.isfinite(value)
            ):
                errors.append(f"{prefix}.value must be a finite number or null")
            if not _is_nonempty_string(item.get("unit"), 40):
                errors.append(f"{prefix}.unit must be a non-empty string up to 40 characters")
            if not _is_nonempty_string(item.get("method"), 500):
                errors.append(f"{prefix}.method must describe the method")
            if not _is_datetime(item.get("observed_at")):
                errors.append(f"{prefix}.observed_at must be an ISO-8601 datetime with timezone")
            evidence = item.get("evidence_status")
            if not _one_of(evidence, EVIDENCE):
                errors.append(f"{prefix}.evidence_status is unsupported")
            if not _is_nonempty_string(item.get("evidence_reference"), 500):
                errors.append(f"{prefix}.evidence_reference must be a non-empty reference")
            if not _one_of(item.get("confidence"), CONFIDENCE):
                errors.append(f"{prefix}.confidence is unsupported")
            if "coverage_note" in item and (
                not isinstance(item["coverage_note"], str) or len(item["coverage_note"]) > 500
            ):
                errors.append(f"{prefix}.coverage_note must be a string up to 500 characters")
            if value is None and evidence != "unknown":
                errors.append(f"{prefix}: null value requires evidence_status=unknown")
            if classification == "synthetic" and not _one_of(evidence, {"synthetic", "unknown"}):
                errors.append(f"{prefix}: synthetic assessment cannot claim non-synthetic evidence")

    limitations = record.get("limitations", [])
    if not isinstance(limitations, list) or any(
        not isinstance(value, str) or len(value) > 500 for value in limitations
    ):
        errors.append("limitations must be an array of strings up to 500 characters")
    return errors
