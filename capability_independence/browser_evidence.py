"""Strict importer for schema-only BrowserBridge CDP evidence."""
from __future__ import annotations
import hashlib
import json
import re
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
    if not isinstance(value, str): raise ValueError("browser_evidence_origin_invalid")
    parsed = urlsplit(value)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("browser_evidence_origin_invalid")
    if parsed.path not in {"", "/"} or parsed.query or parsed.fragment:
        raise ValueError("browser_evidence_origin_must_not_include_path_or_query")
    return parsed.scheme + "://" + parsed.netloc
def _bounded_int(value: Any, field: str) -> int | None:
    if value is None: return None
    if not isinstance(value, int) or isinstance(value, bool) or value < 0 or value > 2**53:
        raise ValueError("browser_evidence_" + field + "_invalid")
    return value
def validate_record(record: Any) -> dict[str, Any]:
    if not isinstance(record, dict) or set(record) - _ALLOWED: raise ValueError("browser_evidence_unknown_fields_rejected")
    if record.get("schema") != SCHEMA: raise ValueError("browser_evidence_schema_mismatch")
    if not isinstance(record.get("observed_at"), str) or len(record["observed_at"]) > 40: raise ValueError("browser_evidence_timestamp_invalid")
    if not HEX.fullmatch(str(record.get("target_id_sha256", ""))): raise ValueError("browser_evidence_target_digest_invalid")
    clean = {"schema": SCHEMA, "observed_at": record["observed_at"], "target_id_sha256": record["target_id_sha256"],
        "origin": _origin(record.get("origin")), "frame_origins": sorted({_origin(x) for x in record.get("frame_origins", [])}),
        "storage_usage_bytes": _bounded_int(record.get("storage_usage_bytes"), "usage"),
        "storage_quota_bytes": _bounded_int(record.get("storage_quota_bytes"), "quota"), "indexeddb": [],
        "service_worker_origins": sorted({_origin(x) for x in record.get("service_worker_origins", [])})}
    if len(clean["frame_origins"]) > 100 or len(clean["service_worker_origins"]) > 100: raise ValueError("browser_evidence_origin_count_exceeded")
    databases = record.get("indexeddb", [])
    if not isinstance(databases, list) or len(databases) > 50: raise ValueError("browser_evidence_database_list_invalid")
    for db in databases:
        if not isinstance(db, dict) or set(db) != {"name", "version", "stores"}: raise ValueError("browser_evidence_database_schema_invalid")
        if not isinstance(db["name"], str) or len(db["name"]) > 128: raise ValueError("browser_evidence_database_name_invalid")
        if not isinstance(db["version"], (int, float)) or isinstance(db["version"], bool) or db["version"] < 0: raise ValueError("browser_evidence_database_version_invalid")
        if not isinstance(db["stores"], list) or len(db["stores"]) > 100: raise ValueError("browser_evidence_store_list_invalid")
        stores = []
        for store in db["stores"]:
            if not isinstance(store, dict) or set(store) != {"name", "keyPath", "autoIncrement", "indexes"}: raise ValueError("browser_evidence_store_schema_invalid")
            if not isinstance(store["name"], str) or len(store["name"]) > 128 or not isinstance(store["autoIncrement"], bool): raise ValueError("browser_evidence_store_fields_invalid")
            if not isinstance(store["keyPath"], dict) or set(store["keyPath"]) - {"type", "value"}: raise ValueError("browser_evidence_key_path_invalid")
            indexes = store["indexes"]
            if not isinstance(indexes, list) or len(indexes) > 100: raise ValueError("browser_evidence_indexes_invalid")
            safe_indexes = []
            for index in indexes:
                if not isinstance(index, dict) or set(index) != {"name", "keyPath", "unique", "multiEntry"}: raise ValueError("browser_evidence_index_schema_invalid")
                if not isinstance(index["name"], str) or not isinstance(index["unique"], bool) or not isinstance(index["multiEntry"], bool): raise ValueError("browser_evidence_index_fields_invalid")
                if not isinstance(index["keyPath"], dict) or set(index["keyPath"]) - {"type", "value"}: raise ValueError("browser_evidence_index_key_path_invalid")
                safe_indexes.append(index)
            stores.append({"name": store["name"], "keyPath": store["keyPath"], "autoIncrement": store["autoIncrement"], "indexes": safe_indexes})
        clean["indexeddb"].append({"name": db["name"], "version": db["version"], "stores": stores})
    error = record.get("observation_error")
    if error is not None:
        if not isinstance(error, str) or len(error) > 160: raise ValueError("browser_evidence_error_invalid")
        clean["observation_error"] = error
    return clean
def ingest_browser_evidence(records: Iterable[dict[str, Any]], database: str | Path,
                            ledger_path: str | Path, max_records: int = 500) -> dict[str, Any]:
    clean_records = []
    for record in records:
        if len(clean_records) >= max_records: raise ValueError("browser_evidence_record_limit_exceeded")
        clean_records.append(validate_record(record))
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
