"""Privacy-bounded public satellite metadata and ADS-B/AIS corridor aggregates.

No imagery pixels, raw telemetry, individual tracks, identifiers, external calls,
or operational targeting are accepted or produced.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
import hashlib
import json
import math
import re
from typing import Any


SCHEMA = "heavenzfire.public-corridor-context.v1"
ALLOWED_PURPOSE = "aggregate_public_context_for_missing_children_accounting"
ALLOWED_LICENSE_STATUS = "verified_public_terms_for_metadata_only"
MIN_CELL_COUNT = 5
MAX_RETENTION_DAYS = 30
IDENTIFIER_KEYS = {
    "tail_number", "tailnumber", "registration", "icao24", "icao_address",
    "mmsi", "callsign", "call_sign", "flight_id", "vessel_id",
    "track_id", "transponder_id", "aircraft_id", "ship_id",
    "latitude", "longitude", "lat", "lon", "lng", "position",
    "track", "track_points", "trajectory", "raw_track", "raw_position",
}
FORBIDDEN_PURPOSES = {
    "locate_person", "identify_child", "track_child", "track_person",
    "target", "surveillance", "law_enforcement_targeting",
}


class GateError(ValueError):
    """Raised when an input violates a privacy, provenance, or authorization gate."""


def _reject_identifiers(value: Any, path: str = "record") -> None:
    if isinstance(value, dict):
        for key, child in value.items():
            normalized = re.sub(r"[^a-z0-9_]", "_", str(key).lower())
            if normalized in IDENTIFIER_KEYS:
                raise GateError(f"individual identifier/track field rejected: {path}.{key}")
            _reject_identifiers(child, f"{path}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            _reject_identifiers(child, f"{path}[{index}]")


def _parse_time(value: str) -> datetime:
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (TypeError, ValueError) as exc:
        raise GateError("timestamp must be ISO-8601 with timezone") from exc
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise GateError("timestamp must include timezone")
    return parsed.astimezone(timezone.utc)


def _check_purpose(purpose: str) -> None:
    if purpose != ALLOWED_PURPOSE or purpose in FORBIDDEN_PURPOSES:
        raise GateError("purpose limitation gate rejected this purpose")


def _check_retention(captured_at: datetime, now: datetime, retention_days: int) -> None:
    if retention_days < 1 or retention_days > MAX_RETENTION_DAYS:
        raise GateError("retention limit must be between 1 and 30 days")
    if now.tzinfo is None or now.utcoffset() is None:
        raise GateError("now must be timezone-aware")
    age = now.astimezone(timezone.utc) - captured_at
    if age < timedelta(0):
        raise GateError("future-dated evidence rejected")
    if age > timedelta(days=retention_days):
        raise GateError("retention limit exceeded")


def satellite_metadata_record(
    metadata: dict[str, Any],
    *,
    purpose: str = ALLOWED_PURPOSE,
    now: datetime | None = None,
    retention_days: int = MAX_RETENTION_DAYS,
) -> dict[str, Any]:
    """Validate and fingerprint metadata only; never accept image bytes or pixels."""
    _check_purpose(purpose)
    _reject_identifiers(metadata)
    required = {
        "source", "license_status", "capture_time", "coarse_footprint",
        "resolution_m", "metadata_only",
    }
    if set(metadata) != required:
        raise GateError("satellite input must contain exactly the approved metadata fields")
    if metadata["metadata_only"] is not True:
        raise GateError("imagery pixels/private imagery are prohibited; metadata_only must be true")
    if metadata["license_status"] != ALLOWED_LICENSE_STATUS:
        raise GateError("public license/terms gate not satisfied for metadata-only use")
    if not all(isinstance(metadata[key], str) and metadata[key].strip()
               for key in ("source", "capture_time", "coarse_footprint")):
        raise GateError("source, capture_time, and coarse_footprint must be non-empty strings")
    resolution = metadata["resolution_m"]
    if isinstance(resolution, bool) or not isinstance(resolution, (int, float)) or not math.isfinite(resolution) or resolution <= 0:
        raise GateError("resolution_m must be a positive finite number")
    captured = _parse_time(metadata["capture_time"])
    current = now or datetime.now(timezone.utc)
    _check_retention(captured, current, retention_days)
    canonical = json.dumps(metadata, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return {
        "schema": "heavenzfire.satellite-metadata-only.v1",
        "source": metadata["source"],
        "license_status": metadata["license_status"],
        "capture_time": captured.isoformat().replace("+00:00", "Z"),
        "coarse_footprint": metadata["coarse_footprint"],
        "resolution_m": float(resolution),
        "metadata_only": True,
        "provenance_sha256": hashlib.sha256(canonical.encode("utf-8")).hexdigest(),
        "hash_scope": "canonical_metadata_only_not_imagery_content",
        "retention_days": retention_days,
        "purpose": purpose,
    }


def aggregate_corridor_buckets(
    rows: list[dict[str, Any]],
    *,
    purpose: str = ALLOWED_PURPOSE,
    now: datetime | None = None,
    retention_days: int = MAX_RETENTION_DAYS,
    min_cell_count: int = MIN_CELL_COUNT,
) -> list[dict[str, Any]]:
    """Combine already-aggregated public corridor buckets; never ingest tracks/pings."""
    _check_purpose(purpose)
    if not 2 <= min_cell_count <= 100:
        raise GateError("small-cell suppression threshold must be between 2 and 100")
    current = now or datetime.now(timezone.utc)
    totals: dict[tuple[str, str, str, float], int] = defaultdict(int)
    for row in rows:
        _reject_identifiers(row)
        if set(row) != {"source_kind", "corridor_id", "bucket_start", "bucket_seconds", "observation_count", "corridor_area_km2"}:
            raise GateError("only pre-aggregated corridor/time-bucket records are accepted")
        if row["source_kind"] not in {"ADS-B", "AIS"}:
            raise GateError("source_kind must be ADS-B or AIS")
        if not isinstance(row["corridor_id"], str) or not row["corridor_id"].strip():
            raise GateError("corridor_id must be a non-empty coarse corridor label")
        bucket = _parse_time(row["bucket_start"])
        _check_retention(bucket, current, retention_days)
        bucket_seconds = row["bucket_seconds"]
        if isinstance(bucket_seconds, bool) or not isinstance(bucket_seconds, int) or bucket_seconds < 60 or bucket_seconds > 86400:
            raise GateError("bucket_seconds must be an integer from 60 through 86400")
        count = row["observation_count"]
        area = row["corridor_area_km2"]
        if isinstance(count, bool) or not isinstance(count, int) or count < 0:
            raise GateError("observation_count must be a non-negative aggregate integer")
        if isinstance(area, bool) or not isinstance(area, (int, float)) or not math.isfinite(area) or area <= 0:
            raise GateError("corridor_area_km2 must be positive and finite")
        key = (row["source_kind"], row["corridor_id"], bucket.isoformat().replace("+00:00", "Z"), bucket_seconds, float(area))
        totals[key] += count

    output = []
    for (kind, corridor, bucket, bucket_seconds, area), count in sorted(totals.items()):
        if count < min_cell_count:
            output.append({
                "source_kind": kind, "corridor_id": corridor, "bucket_start": bucket, "bucket_seconds": bucket_seconds,
                "suppressed": True, "observation_count": None, "density_per_km2": None,
                "suppression_reason": "small_cell_below_threshold",
            })
        else:
            output.append({
                "source_kind": kind, "corridor_id": corridor, "bucket_start": bucket, "bucket_seconds": bucket_seconds,
                "suppressed": False, "observation_count": count,
                "density_per_km2": round(count / area, 6),
                "suppression_reason": None,
            })
    return output


def authorize_operational_use_or_external_sharing(
    *, human_review_approved: bool, licensed_counsel_approved: bool
) -> None:
    """Fail closed; the lane itself never contacts anyone or performs operations."""
    if human_review_approved is not True or licensed_counsel_approved is not True:
        raise GateError("operational use/external sharing blocked pending human review and licensed-counsel sign-off")


def evidence_limitations() -> list[str]:
    return [
        "Satellite imagery metadata cannot identify a child or establish a child's location.",
        "ADS-B/AIS coverage is incomplete and may contain gaps, outages, spoofing, or inaccurate reports.",
        "Corridor/time-bucket aggregates are contextual only and never prove a child's movement or identity.",
        "Correlation is not causation; no individual track, target, or inference is produced.",
    ]
