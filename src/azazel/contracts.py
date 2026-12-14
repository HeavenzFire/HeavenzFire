"""Executable shared-state and engine contracts for Azazel Phase 0/1.

Only Python's standard library is required. This module enforces software contracts;
it does not simulate human physiology or establish subjective experience.
"""
from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import json
import threading
import uuid
from typing import Any, Mapping


CAPABILITY_STATUSES = frozenset({
    "NOT_YET_IMPLEMENTED", "MODELED", "SIMULATED",
    "SENSOR_CONNECTED", "VALIDATED",
})
ENGINE_CONTRACTS = {
    "body": {
        "partition": "body",
        "operations": ("get_anatomy", "set_pose", "set_visualization", "map_region"),
        "description": "Adult anatomical reference geometry and neutral medical layers.",
        "default_status": "NOT_YET_IMPLEMENTED",
    },
    "physiology": {
        "partition": "physiology",
        "operations": ("advance", "query_organ", "apply_intervention", "homeostasis_check", "export_pbpk"),
        "description": "Explicitly parameterized physiological model state; not clinical advice.",
        "default_status": "NOT_YET_IMPLEMENTED",
    },
    "sensory": {
        "partition": "sensory",
        "operations": ("request_session", "ingest_frame", "ingest_audio", "ingest_simulated_signal", "calibrate", "revoke_session"),
        "description": "Timestamped sensor/synthetic observations with consent and retention metadata.",
        "default_status": "NOT_YET_IMPLEMENTED",
    },
    "perception": {
        "partition": "perception",
        "operations": ("update_scene", "resolve_self_body", "query_object", "build_spatial_map", "explain_percept"),
        "description": "Provenance-bearing scene graph and self/environment correspondence.",
        "default_status": "NOT_YET_IMPLEMENTED",
    },
    "affective": {
        "partition": "affective",
        "operations": ("appraise", "get_state", "regulate", "explain_transition"),
        "description": "Bounded computational affect variables; not evidence of subjective feeling.",
        "default_status": "NOT_YET_IMPLEMENTED",
    },
    "motor": {
        "partition": "motor",
        "operations": ("plan_action", "execute", "stop", "get_pose", "validate_kinematics"),
        "description": "Constrained avatar movement; physical actuation disabled by default.",
        "default_status": "NOT_YET_IMPLEMENTED",
    },
    "environment": {
        "partition": "environment",
        "operations": ("load_scene", "place_object", "query_scene", "bind_display", "snapshot"),
        "description": "Persistent virtual room, furniture, displays, and coordinate frames.",
        "default_status": "NOT_YET_IMPLEMENTED",
    },
    "research": {
        "partition": "research",
        "operations": ("create_protocol", "run_experiment", "compare_runs", "validate_model", "export_evidence"),
        "description": "Reproducible research manifests, hypotheses, uncertainty, and validation records.",
        "default_status": "NOT_YET_IMPLEMENTED",
    },
}
SENSITIVE_PARTITIONS = frozenset({"body", "physiology", "sensory", "perception", "research"})


class ContractError(ValueError):
    """A command or state violates the published contract."""


class VersionConflict(ContractError):
    """The caller attempted to commit against a stale aggregate version."""


class PermissionDenied(ContractError):
    """A sensor or sensitive operation lacks a valid, explicit permission grant."""


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _canonical(value: Any) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def _digest(value: Any) -> str:
    return hashlib.sha256(_canonical(value)).hexdigest()


def initial_state(state_id: str | None = None) -> dict[str, Any]:
    now = _utc_now()
    state = {
        "schema": "azazel.state.v1",
        "stateId": state_id or str(uuid.uuid4()),
        "aggregateVersion": 0,
        "createdAt": now,
        "updatedAt": now,
        "identity": {
            "presentation": "adult_female_reference",
            "framing": "neutral_medical_scientific",
            "status": "MODELED",
        },
        "body": {"status": "NOT_YET_IMPLEMENTED", "anatomy": {}, "pose": {}},
        "physiology": {"status": "NOT_YET_IMPLEMENTED", "variables": {}, "models": {}},
        "sensory": {"status": "NOT_YET_IMPLEMENTED", "sessions": {}, "observations": []},
        "perception": {"status": "NOT_YET_IMPLEMENTED", "scene": {}, "confidence": {}},
        "affective": {"status": "NOT_YET_IMPLEMENTED", "valence": 0.0, "arousal": 0.0, "labels": []},
        "motor": {"status": "NOT_YET_IMPLEMENTED", "pose": {}, "plans": {}},
        "environment": {"status": "NOT_YET_IMPLEMENTED", "sceneId": None, "objects": {}},
        "research": {"status": "NOT_YET_IMPLEMENTED", "protocols": {}, "runs": {}},
        "capabilities": {name: {"status": "NOT_YET_IMPLEMENTED", "evidence": []} for name in ENGINE_CONTRACTS},
        "permissions": {"camera": [], "microphone": [], "screen": []},
        "provenance": {"lastEventHash": None, "eventCount": 0},
        "safety": {"emergencyStop": False, "externalActuation": False},
    }
    validate_state(state)
    return state


def validate_state(state: Mapping[str, Any]) -> None:
    if not isinstance(state, Mapping):
        raise ContractError("state must be an object")
    required = {
        "schema", "stateId", "aggregateVersion", "createdAt", "updatedAt",
        "identity", "body", "physiology", "sensory", "perception", "affective",
        "motor", "environment", "research", "capabilities", "permissions",
        "provenance", "safety",
    }
    missing = required - set(state)
    if missing:
        raise ContractError(f"state missing required fields: {sorted(missing)}")
    if state["schema"] != "azazel.state.v1":
        raise ContractError("unsupported state schema")
    if not isinstance(state["stateId"], str) or not state["stateId"]:
        raise ContractError("stateId must be a non-empty string")
    if not isinstance(state["aggregateVersion"], int) or state["aggregateVersion"] < 0:
        raise ContractError("aggregateVersion must be a non-negative integer")
    for engine, contract in ENGINE_CONTRACTS.items():
        partition = contract["partition"]
        if not isinstance(state.get(partition), Mapping):
            raise ContractError(f"{partition} partition must be an object")
        capability = state["capabilities"].get(engine)
        if not isinstance(capability, Mapping) or capability.get("status") not in CAPABILITY_STATUSES:
            raise ContractError(f"{engine} capability must use a recognized status")
        if state[partition].get("status") not in CAPABILITY_STATUSES:
            raise ContractError(f"{partition} status must use a recognized status")
    for modality in ("camera", "microphone", "screen"):
        if modality not in state["permissions"] or not isinstance(state["permissions"][modality], list):
            raise ContractError(f"permissions.{modality} must be a list")


@dataclass(frozen=True)
class CommitResult:
    accepted: bool
    aggregate_version: int
    event: dict[str, Any]
    replayed: bool = False


class AzazelStateStore:
    """Thread-safe in-memory reference store; persistence adapter is a later phase."""

    def __init__(self, state: Mapping[str, Any] | None = None):
        self._state = deepcopy(dict(state)) if state is not None else initial_state()
        validate_state(self._state)
        self._events: list[dict[str, Any]] = []
        self._idempotency: dict[str, CommitResult] = {}
        self._lock = threading.RLock()

    def read(self) -> dict[str, Any]:
        with self._lock:
            return deepcopy(self._state)

    def events(self) -> list[dict[str, Any]]:
        with self._lock:
            return deepcopy(self._events)

    def commit(
        self, *, expected_version: int, actor: str, event_type: str,
        partition: str, patch: Mapping[str, Any], idempotency_key: str,
        correlation_id: str | None = None, permission_session: str | None = None,
    ) -> CommitResult:
        with self._lock:
            if not actor or not event_type or not idempotency_key:
                raise ContractError("actor, event_type, and idempotency_key are required")
            if idempotency_key in self._idempotency:
                prior = self._idempotency[idempotency_key]
                return CommitResult(prior.accepted, prior.aggregate_version, deepcopy(prior.event), True)
            if partition not in {c["partition"] for c in ENGINE_CONTRACTS.values()} | {"identity", "permissions", "safety"}:
                raise ContractError("unknown state partition")
            if expected_version != self._state["aggregateVersion"]:
                raise VersionConflict(f"expected {expected_version}; current {self._state['aggregateVersion']}")
            if not isinstance(patch, Mapping):
                raise ContractError("patch must be an object")
            if partition == "sensory":
                raise PermissionDenied("sensor state must use the consent-aware sensor methods")
            if partition == "permissions":
                raise PermissionDenied("permission changes require the dedicated consent API")
            if partition == "safety" and patch.get("externalActuation") is True:
                raise PermissionDenied("physical-world actuation is disabled in Phase 0/1")
            if partition in SENSITIVE_PARTITIONS and partition != "body" and not actor:
                raise PermissionDenied("sensitive state requires an identified actor")
            next_state = deepcopy(self._state)
            next_state[partition].update(deepcopy(dict(patch)))
            next_state["aggregateVersion"] += 1
            next_state["updatedAt"] = _utc_now()
            validate_state(next_state)
            envelope = {
                "eventId": str(uuid.uuid4()),
                "eventType": event_type,
                "schema": "heavenzfire.event.v1",
                "schemaVersion": 1,
                "occurredAt": _utc_now(),
                "recordedAt": _utc_now(),
                "actor": actor,
                "aggregate": {"type": "azazel.state", "id": next_state["stateId"], "version": next_state["aggregateVersion"]},
                "correlationId": correlation_id or str(uuid.uuid4()),
                "causationId": None,
                "idempotencyKey": idempotency_key,
                "payload": {"partition": partition, "patch": deepcopy(dict(patch))},
                "provenance": {"source": "azazel.contract-runtime", "status": "MODELED"},
                "dataClassification": "SENSITIVE" if partition in SENSITIVE_PARTITIONS else "INTERNAL",
                "permissionSession": permission_session,
                "previousEventHash": self._state["provenance"]["lastEventHash"],
            }
            envelope["integrityDigest"] = _digest(envelope)
            next_state["provenance"] = {
                "lastEventHash": envelope["integrityDigest"],
                "eventCount": self._state["provenance"]["eventCount"] + 1,
            }
            self._state = next_state
            self._events.append(envelope)
            result = CommitResult(True, next_state["aggregateVersion"], deepcopy(envelope))
            self._idempotency[idempotency_key] = result
            return result

    def grant_sensor(self, *, modality: str, actor: str, purpose: str, expires_at: str, grant_id: str) -> CommitResult:
        if modality not in {"camera", "microphone", "screen"}:
            raise ContractError("unsupported sensor modality")
        if not actor or not purpose or not grant_id or not expires_at:
            raise ContractError("sensor grant requires actor, purpose, expiry, and grant_id")
        with self._lock:
            state = self.read()
            grants = state["permissions"][modality]
            grants.append({"grantId": grant_id, "actor": actor, "purpose": purpose, "expiresAt": expires_at, "active": True})
            return self._commit_permission(modality, grants, state["aggregateVersion"], actor, "azazel.sensor.permission.granted.v1", grant_id)

    def revoke_sensor(self, *, modality: str, grant_id: str, actor: str) -> CommitResult:
        if modality not in {"camera", "microphone", "screen"}:
            raise ContractError("unsupported sensor modality")
        with self._lock:
            state = self.read()
            grants = state["permissions"][modality]
            found = False
            for grant in grants:
                if grant["grantId"] == grant_id and grant["active"]:
                    grant["active"] = False
                    found = True
            if not found:
                raise PermissionDenied("active sensor grant not found")
            return self._commit_permission(modality, grants, state["aggregateVersion"], actor, "azazel.sensor.permission.revoked.v1", f"revoke:{grant_id}")

    def authorize_sensor_use(self, *, modality: str, grant_id: str, purpose: str) -> bool:
        if modality not in {"camera", "microphone", "screen"}:
            raise ContractError("unsupported sensor modality")
        with self._lock:
            for grant in self._state["permissions"][modality]:
                if grant["grantId"] == grant_id and grant["active"] and grant["purpose"] == purpose:
                    try:
                        expiry = datetime.fromisoformat(grant["expiresAt"].replace("Z", "+00:00"))
                    except ValueError as exc:
                        raise ContractError("expiresAt must be ISO-8601") from exc
                    if expiry.tzinfo is None:
                        raise ContractError("expiresAt must include a timezone")
                    return expiry > datetime.now(timezone.utc)
            return False

    def _commit_permission(self, modality, grants, expected_version, actor, event_type, key):
        next_state = deepcopy(self._state)
        next_state["permissions"][modality] = deepcopy(grants)
        next_state["aggregateVersion"] += 1
        next_state["updatedAt"] = _utc_now()
        envelope = {
            "eventId": str(uuid.uuid4()), "eventType": event_type,
            "schema": "heavenzfire.event.v1", "schemaVersion": 1,
            "occurredAt": _utc_now(), "recordedAt": _utc_now(), "actor": actor,
            "aggregate": {"type": "azazel.state", "id": next_state["stateId"], "version": next_state["aggregateVersion"]},
            "correlationId": str(uuid.uuid4()), "causationId": None, "idempotencyKey": key,
            "payload": {"modality": modality, "grants": deepcopy(grants)},
            "provenance": {"source": "azazel.consent-api", "status": "MODELED"},
            "dataClassification": "RESTRICTED", "permissionSession": None,
            "previousEventHash": self._state["provenance"]["lastEventHash"],
        }
        envelope["integrityDigest"] = _digest(envelope)
        next_state["provenance"] = {"lastEventHash": envelope["integrityDigest"], "eventCount": self._state["provenance"]["eventCount"] + 1}
        self._state = next_state
        self._events.append(envelope)
        result = CommitResult(True, next_state["aggregateVersion"], deepcopy(envelope))
        self._idempotency[key] = result
        return result


def verify_event_chain(events: list[Mapping[str, Any]]) -> bool:
    previous = None
    for event in events:
        candidate = dict(event)
        claimed = candidate.pop("integrityDigest", None)
        if candidate.get("previousEventHash") != previous or claimed != _digest(candidate):
            return False
        previous = claimed
    return True
