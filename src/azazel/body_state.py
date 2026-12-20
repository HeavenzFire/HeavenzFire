"""Strict, bounded JSON ingestion for Azazel body-state v1.

This module validates the serialized boundary before callers use state data.
It does not validate clinical meaning, anatomy identity, or model correctness.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator, FormatChecker

MAX_BODY_STATE_BYTES = 65_536
_REPOSITORY_ROOT = Path(__file__).resolve().parents[2]
_SCHEMA_PATH = _REPOSITORY_ROOT / "schemas" / "azazel" / "body-state.schema.json"
_SCHEMA = json.loads(_SCHEMA_PATH.read_text(encoding="utf-8"))
Draft202012Validator.check_schema(_SCHEMA)
_VALIDATOR = Draft202012Validator(_SCHEMA, format_checker=FormatChecker())


class BodyStateInputError(ValueError):
    """Serialized body-state input is malformed, oversized, or invalid."""


def _unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise BodyStateInputError(f"duplicate_json_key:{key}")
        result[key] = value
    return result


def _reject_constant(value: str) -> None:
    raise BodyStateInputError(f"non_finite_json_constant:{value}")


def validate_body_state(state: Any) -> dict[str, Any]:
    """Validate an already-decoded body-state object and return it unchanged."""
    if not isinstance(state, dict):
        raise BodyStateInputError("body_state_root_must_be_object")

    errors = sorted(
        _VALIDATOR.iter_errors(state),
        key=lambda error: (list(map(str, error.absolute_path)), error.message),
    )
    messages = []
    for error in errors:
        path = ".".join(str(part) for part in error.absolute_path) or "$"
        messages.append(f"{path}:{error.message}")

    physiology = state.get("physiology", [])
    if isinstance(physiology, list):
        for index, item in enumerate(physiology):
            if not isinstance(item, dict):
                continue
            uncertainty = item.get("uncertainty", {})
            if not isinstance(uncertainty, dict) or uncertainty.get("kind") != "interval":
                continue
            lower, upper = uncertainty.get("lower"), uncertainty.get("upper")
            if type(lower) in (int, float) and type(upper) in (int, float) and lower > upper:
                messages.append(
                    f"physiology[{index}].uncertainty.lower:must_be_lte_upper"
                )

    if messages:
        raise BodyStateInputError("; ".join(messages))
    return state


def parse_body_state(payload: bytes | bytearray | memoryview | str) -> dict[str, Any]:
    """Decode strict UTF-8 JSON under 64 KiB, reject ambiguity, then validate."""
    if isinstance(payload, str):
        try:
            raw = payload.encode("utf-8", errors="strict")
        except UnicodeEncodeError as exc:
            raise BodyStateInputError("body_state_text_not_valid_utf8") from exc
    elif isinstance(payload, (bytes, bytearray, memoryview)):
        raw = bytes(payload)
    else:
        raise BodyStateInputError("body_state_payload_must_be_bytes_or_text")

    if len(raw) > MAX_BODY_STATE_BYTES:
        raise BodyStateInputError(
            f"body_state_payload_too_large:max={MAX_BODY_STATE_BYTES}"
        )
    try:
        text = raw.decode("utf-8", errors="strict")
        state = json.loads(
            text,
            object_pairs_hook=_unique_object,
            parse_constant=_reject_constant,
        )
    except BodyStateInputError:
        raise
    except (UnicodeDecodeError, json.JSONDecodeError, RecursionError, ValueError) as exc:
        raise BodyStateInputError("body_state_payload_invalid_json") from exc

    return validate_body_state(state)
