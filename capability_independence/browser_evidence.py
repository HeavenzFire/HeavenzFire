"""Strict importer for schema-only BrowserBridge CDP evidence."""
from __future__ import annotations
import hashlib
import json
import math
import re
from datetime import datetime
from pathlib import Path
from typing import Any, Iterable
from urllib.parse import urlsplit
from .ingest import ingest_text
from .knowledge import KnowledgeStore
from .ledger import EvidenceLedger
SCHEMA = "heavenzfire.browser-evidence.v1"
HEX = re.compile(r"^[0-9a-f]{64}$")
_ALLOWED = {"schema", "observed_at", "target_id_sha256", "origin", "frame_origins", "storage_usage_bytes",
            "storage_quota_bytes", "indexeddb", "service_worker_origins", "observation_error"}
def _origin(value: Any) -> str:
    if not isinstance(value, str) or value != value.strip() or any(ch in value for ch in "\r\n\t"):
        raise ValueError("browser_evidence_origin_invalid")
    try:
        parsed = urlsplit(value)
        port = parsed.port
        hostname = parsed.hostname
    except ValueError:
        raise ValueError("browser_evidence_origin_invalid") from None
    if (parsed.scheme not in {"http", "https"} or not hostname or parsed.username or parsed.password
            or parsed.path not in {"", "/"} or parsed.query or parsed.fragment):
        raise ValueError("browser_evidence_origin_must_not_include_path_or_query")
    try:
        host = hostname.encode("idna").decode("ascii").lower()
    except UnicodeError:
        raise ValueError("browser_evidence_origin_invalid") from None
    if ":" in host:
        host = "[" + host + "]"
    if port is not None and not 1 <= port <= 65535:
        raise ValueError("browser_evidence_origin_invalid")
    if port == (80 if parsed.scheme == "http" else 443):
        port = None
    authority = host + ((":" + str(port)) if port is not None else "")
    return parsed.scheme.lower() + "://" + authority


def _bounded_int(value: Any, field: str) -> int | None:
    if value is None: return None
    if not isinstance(value, int) or isinstance(value, bool) or value < 0 or value > 2**53:
        raise ValueError("browser_evidence_" + field + "_invalid")
    return value


def _timestamp(value: Any) -> str:
    if not isinstance(value, str) or len(value) > 40:
        raise ValueError("browser_evidence_timestamp_invalid")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise ValueError("browser_evidence_timestamp_invalid") from None
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ValueError("browser_evidence_timestamp_must_be_timezone_aware")
    return value


def _name(value: Any, field: str) -> str:
    if not isinstance(value, str) or len(value) > 128 or any(ord(ch) < 32 for ch in value):
        raise ValueError("browser_evidence_" + field + "_invalid")
    return value


def _key_path(value: Any, field: str) -> dict[str, Any]:
    if not isinstance(value, dict) or set(value) - {"type", "value"} or "type" not in value:
        raise ValueError("browser_evidence_" + field + "_invalid")
    kind = value["type"]
    if not isinstance(kind, str):
        raise ValueError("browser_evidence_" + field + "_invalid")
    if kind in {"unknown", "null"}:
        if "value" in value:
            raise ValueError("browser_evidence_" + field + "_invalid")
        return {"type": kind}
    if kind == "string":
        raw = value.get("value")
        if not isinstance(raw, str) or not raw or len(raw) > 128 or any(ord(ch) < 32 for ch in raw):
            raise ValueError("browser_evidence_" + field + "_invalid")
        return {"type": kind, "value": raw}
    if kind == "array":
        raw = value.get("value")
        if (not isinstance(raw, list) or not raw or len(raw) > 32
                or any(not isinstance(item, str) or not item or len(item) > 128
                       or any(ord(ch) < 32 for ch in item) for item in raw)):
            raise ValueError("browser_evidence_" + field + "_invalid")
        return {"type": kind, "value": list(raw)}
    raise ValueError("browser_evidence_" + field + "_invalid")


def _origin_list(value: Any, field: str) -> list[str]:
    if not isinstance(value, list) or len(value) > 100:
        raise ValueError("browser_evidence_" + field + "_invalid")
    return sorted({_origin(item) for item in value})


def validate_record(record: Any) -> dict[str, Any]:
    required = {"schema", "observed_at", "target_id_sha256", "origin"}
    if not isinstance(record, dict):
        raise ValueError("browser_evidence_record_invalid")
    if record.get("schema") != SCHEMA:
        raise ValueError("browser_evidence_schema_mismatch")
    if set(record) - _ALLOWED:
        raise ValueError("browser_evidence_unknown_fields_rejected")
    if not required.issubset(record):
        raise ValueError("browser_evidence_required_fields_missing")
    observed_at = _timestamp(record["observed_at"])
    target_digest = record["target_id_sha256"]
    if not isinstance(target_digest, str) or not HEX.fullmatch(target_digest):
        raise ValueError("browser_evidence_target_digest_invalid")
    clean = {
        "schema": SCHEMA,
        "observed_at": observed_at,
        "target_id_sha256": target_digest,
        "origin": _origin(record["origin"]),
        "frame_origins": _origin_list(record.get("frame_origins", []), "frame_origins"),
        "storage_usage_bytes": _bounded_int(record.get("storage_usage_bytes"), "usage"),
        "storage_quota_bytes": _bounded_int(record.get("storage_quota_bytes"), "quota"),
        "indexeddb": [],
        "service_worker_origins": _origin_list(record.get("service_worker_origins", []), "service_worker_origins"),
    }
    databases = record.get("indexeddb", [])
    if not isinstance(databases, list) or len(databases) > 50:
        raise ValueError("browser_evidence_database_list_invalid")
    for db in databases:
        if not isinstance(db, dict) or set(db) != {"name", "version", "stores"}:
            raise ValueError("browser_evidence_database_schema_invalid")
        version = db["version"]
        if (not isinstance(version, (int, float)) or isinstance(version, bool)
                or not math.isfinite(version) or version < 0 or version > 2**53):
            raise ValueError("browser_evidence_database_version_invalid")
        if not isinstance(db["stores"], list) or len(db["stores"]) > 100:
            raise ValueError("browser_evidence_store_list_invalid")
        stores = []
        for store in db["stores"]:
            if not isinstance(store, dict) or set(store) != {"name", "keyPath", "autoIncrement", "indexes"}:
                raise ValueError("browser_evidence_store_schema_invalid")
            if not isinstance(store["autoIncrement"], bool):
                raise ValueError("browser_evidence_store_fields_invalid")
            indexes = store["indexes"]
            if not isinstance(indexes, list) or len(indexes) > 100:
                raise ValueError("browser_evidence_indexes_invalid")
            safe_indexes = []
            for index in indexes:
                if not isinstance(index, dict) or set(index) != {"name", "keyPath", "unique", "multiEntry"}:
                    raise ValueError("browser_evidence_index_schema_invalid")
                if not isinstance(index["unique"], bool) or not isinstance(index["multiEntry"], bool):
                    raise ValueError("browser_evidence_index_fields_invalid")
                safe_indexes.append({
                    "name": _name(index["name"], "index_name"),
                    "keyPath": _key_path(index["keyPath"], "index_key_path"),
                    "unique": index["unique"],
                    "multiEntry": index["multiEntry"],
                })
            stores.append({
                "name": _name(store["name"], "store_name"),
                "keyPath": _key_path(store["keyPath"], "store_key_path"),
                "autoIncrement": store["autoIncrement"],
                "indexes": safe_indexes,
            })
        clean["indexeddb"].append({
            "name": _name(db["name"], "database_name"),
            "version": version,
            "stores": stores,
        })
    error = record.get("observation_error")
    if error is not None:
        if error not in {"target_snapshot_failed", "target_snapshot_too_large"}:
            raise ValueError("browser_evidence_error_invalid")
        clean["observation_error"] = error
    return clean


def ingest_browser_evidence(records: Iterable[dict[str, Any]], database: str | Path,
                            ledger_path: str | Path, max_records: int = 500) -> dict[str, Any]:
    if not isinstance(max_records, int) or isinstance(max_records, bool) or not 1 <= max_records <= 500:
        raise ValueError("browser_evidence_record_limit_invalid")
    clean_records = []
    total_bytes = 0
    for record in records:
        if len(clean_records) >= max_records: raise ValueError("browser_evidence_record_limit_exceeded")
        clean = validate_record(record)
        encoded = json.dumps(clean, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
        size = len(encoded.encode("utf-8"))
        if size > 65536: raise ValueError("browser_evidence_record_too_large")
        total_bytes += size
        if total_bytes > 2_000_000: raise ValueError("browser_evidence_batch_too_large")
        clean_records.append(clean)
    if not clean_records: return {"ingested_records": 0, "documents": []}
    ledger, receipts = EvidenceLedger(ledger_path), []
    with KnowledgeStore(database, ledger) as store:
        for record in clean_records:
            content = json.dumps(record, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
            digest = hashlib.sha256(content.encode("utf-8")).hexdigest()
            source = "browser-evidence/" + urlsplit(record["origin"]).hostname + "/" + record["target_id_sha256"][:16] + ".json"
            doc = ingest_text(source, content, max_bytes=65536)
            receipt = store.ingest(doc)
            ledger.append({"kind": "browser_evidence_ingested", "origin": record["origin"], "target_id_sha256": record["target_id_sha256"],
                           "record_sha256": digest, "document_id": receipt["document_id"], "chunk_count": receipt["chunk_count"]})
            receipts.append(receipt)
    return {"ingested_records": len(receipts), "documents": receipts, "ledger_verified": ledger.verify()}
def ingest_browser_evidence_file(path: str | Path, database: str | Path, ledger_path: str | Path,
                                 max_bytes: int = 2_000_000) -> dict[str, Any]:
    source = Path(path).expanduser().resolve(strict=True)
    if not source.is_file() or source.stat().st_size > max_bytes: raise ValueError("browser_evidence_file_missing_or_too_large")
    records = []
    with source.open("r", encoding="utf-8") as stream:
        for line in stream:
            if not line.strip(): continue
            if len(records) >= 500: raise ValueError("browser_evidence_record_limit_exceeded")
            try: records.append(json.loads(line))
            except json.JSONDecodeError: raise ValueError("browser_evidence_jsonl_invalid") from None
    return ingest_browser_evidence(records, database, ledger_path)
