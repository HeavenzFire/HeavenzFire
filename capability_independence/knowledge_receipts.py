"""Independent verification receipts for grounded inference and local corpus state."""
from __future__ import annotations

import hashlib
import json
import re
import sqlite3
from pathlib import Path
from typing import Any

from .ledger import EvidenceLedger

_HEX = re.compile(r"^[0-9a-f]{64}$")


def verify_brain_receipts(records: list[dict[str, Any]]) -> dict[str, Any]:
    """Cross-check inference start/response/answer links and exact citation membership."""
    by_hash = {record.get("record_hash"): record for record in records if isinstance(record, dict)}
    starts = {
        (record.get("event", {}).get("run_id"), record.get("event", {}).get("attempt_id")): record
        for record in records
        if record.get("event", {}).get("kind") == "brain_inference_started"
    }
    responses = {
        record.get("record_hash"): record
        for record in records
        if record.get("event", {}).get("kind") == "brain_inference_response"
    }
    verified_answers = []
    failures = []
    for record in records:
        event = record.get("event", {})
        if event.get("kind") != "brain_answer_verified":
            continue
        key = (event.get("run_id"), event.get("attempt_id"))
        start = starts.get(key)
        response_hash = event.get("inference_response_receipt_hash")
        response = responses.get(response_hash)
        start_hash = event.get("inference_start_receipt_hash")
        linked_start = by_hash.get(start_hash)
        start_event = start.get("event", {}) if start else {}
        response_event = response.get("event", {}) if response else {}
        citations = event.get("citations", [])
        chunk_ids = event.get("chunk_ids", [])
        source_digests = event.get("source_sha256s", [])
        model_digest = event.get("model_identity_sha256")
        valid = bool(
            start and response and linked_start
            and start.get("record_hash") == start_hash
            and response_event.get("start_receipt_hash") == start_hash
            and start_event.get("run_id") == event.get("run_id")
            and start_event.get("attempt_id") == event.get("attempt_id")
            and response_event.get("run_id") == event.get("run_id")
            and response_event.get("attempt_id") == event.get("attempt_id")
            and start_event.get("model_id") == event.get("model_id")
            and response_event.get("model_id") == event.get("model_id")
            and start_event.get("model_identity_sha256") == model_digest
            and response_event.get("model_identity_sha256") == model_digest
            and start_event.get("lane") == event.get("lane")
            and response_event.get("lane") == event.get("lane")
            and response_event.get("output_sha256") == event.get("output_sha256")
            and start_event.get("chunk_ids") == event.get("chunk_ids")
            and response_event.get("chunk_ids") == event.get("chunk_ids")
            and start_event.get("source_sha256s") == event.get("source_sha256s")
            and response_event.get("source_sha256s") == event.get("source_sha256s")
            and isinstance(model_digest, str) and _HEX.fullmatch(model_digest)
            and isinstance(event.get("output_sha256"), str) and _HEX.fullmatch(event["output_sha256"])
            and isinstance(citations, list) and bool(citations)
            and all(isinstance(item, str) and _HEX.fullmatch(item) for item in citations)
            and isinstance(chunk_ids, list) and all(isinstance(item, str) and _HEX.fullmatch(item) for item in chunk_ids)
            and set(citations).issubset(set(chunk_ids))
            and isinstance(source_digests, list) and bool(source_digests)
            and all(isinstance(item, str) and _HEX.fullmatch(item) for item in source_digests)
            and isinstance(event.get("answer_sha256"), str) and _HEX.fullmatch(event["answer_sha256"])
        )
        if valid:
            verified_answers.append({
                "run_id": event.get("run_id"),
                "attempt_id": event.get("attempt_id"),
                "record_hash": record.get("record_hash"),
                "inference_response_receipt_hash": response_hash,
                "citation_count": len(citations),
                "status": "verified",
            })
        else:
            failures.append({
                "run_id": event.get("run_id"),
                "attempt_id": event.get("attempt_id"),
                "record_hash": record.get("record_hash"),
                "status": "invalid",
            })
    return {
        "verified_answer_count": len(verified_answers),
        "invalid_answer_count": len(failures),
        "answers": verified_answers,
        "invalid": failures,
        "all_verified": bool(verified_answers) and not failures,
        "status": "verified" if verified_answers and not failures else ("invalid" if failures else "no_verified_answers"),
    }


def verify_citations_against_database(
    records: list[dict[str, Any]], connection: sqlite3.Connection
) -> dict[str, Any]:
    """Resolve each cited chunk from SQLite and recompute its deterministic chunk ID."""
    answer_count = 0
    verified_count = 0
    invalid: list[dict[str, Any]] = []
    query = """SELECT c.document_id,c.chunk_index,c.start_char,c.end_char,c.chunker_version,c.text,
                      d.source_name,d.source_sha256
               FROM chunks c JOIN documents d USING(document_id) WHERE c.chunk_id=?"""
    for record in records:
        event = record.get("event", {})
        if event.get("kind") != "brain_answer_verified":
            continue
        answer_count += 1
        allowed_sources = set(event.get("source_sha256s", []))
        for chunk_id in event.get("citations", []):
            row = connection.execute(query, (chunk_id,)).fetchone()
            if row is None:
                invalid.append({"record_hash": record.get("record_hash"), "chunk_id": chunk_id, "reason": "chunk_missing"})
                continue
            document_id, index, start, end, version, body, source_name, source_digest = row
            expected_document_id = hashlib.sha256((source_name + "\0" + source_digest).encode("utf-8")).hexdigest()
            identity = "\0".join((expected_document_id, version, str(index), str(start), str(end), body))
            expected_chunk_id = hashlib.sha256(identity.encode("utf-8")).hexdigest()
            if (document_id != expected_document_id or chunk_id != expected_chunk_id
                    or source_digest not in allowed_sources or end - start != len(body)):
                invalid.append({"record_hash": record.get("record_hash"), "chunk_id": chunk_id, "reason": "chunk_provenance_mismatch"})
                continue
            verified_count += 1
    return {
        "status": "verified" if answer_count and not invalid and verified_count else ("invalid" if invalid else "no_verified_answers"),
        "answer_count": answer_count,
        "verified_citation_count": verified_count,
        "invalid_citation_count": len(invalid),
        "invalid": invalid,
        "all_verified": bool(answer_count) and not invalid and verified_count > 0,
    }


def build_evidence_receipt(ledger_path: str | Path, database_path: str | Path) -> dict[str, Any]:
    """Verify the hash chain, inference receipts and SQLite citations without modifying either."""
    ledger = EvidenceLedger(ledger_path)
    try:
        chain_valid = ledger.verify()
        records = ledger.records()
        chain_error = None
    except (OSError, ValueError, TypeError, KeyError) as exc:
        chain_valid, records, chain_error = False, [], type(exc).__name__

    brain = verify_brain_receipts(records) if chain_valid else {
        "verified_answer_count": 0, "invalid_answer_count": 0,
        "answers": [], "invalid": [], "all_verified": False, "status": "ledger_invalid",
    }
    corpus: dict[str, Any] = {"status": "unknown", "documents": None, "chunks": None}
    database_citations: dict[str, Any] = {"status": "unknown", "answer_count": 0,
        "verified_citation_count": 0, "invalid_citation_count": 0, "invalid": [], "all_verified": False}
    database = Path(database_path).expanduser()
    if database.is_file():
        connection = None
        try:
            uri = "file:" + database.resolve().as_posix() + "?mode=ro"
            connection = sqlite3.connect(uri, uri=True)
            documents = int(connection.execute("SELECT COUNT(*) FROM documents").fetchone()[0])
            chunks = int(connection.execute("SELECT COUNT(*) FROM chunks").fetchone()[0])
            corpus = {"status": "measured", "documents": documents, "chunks": chunks}
            if chain_valid:
                database_citations = verify_citations_against_database(records, connection)
        except (OSError, sqlite3.Error) as exc:
            corpus = {"status": "unavailable", "error": type(exc).__name__}
            database_citations = {"status": "unavailable", "error": type(exc).__name__,
                "answer_count": 0, "verified_citation_count": 0, "invalid_citation_count": 0,
                "invalid": [], "all_verified": False}
        finally:
            if connection is not None:
                connection.close()

    receipt: dict[str, Any] = {
        "schema": "heavenzfire.independent-evidence-receipt.v1",
        "ledger": {
            "verified": chain_valid,
            "record_count": len(records),
            "chain_tip_sha256": ledger.last_hash() if chain_valid else None,
            "error": chain_error,
        },
        "grounded_brain": brain,
        "database_citations": database_citations,
        "corpus": corpus,
        "egress": {
            "policy": "local-only loopback clients; cloud fallback requires explicit opt-in",
            "observed_egress": "not instrumented; cannot be claimed absent from this receipt",
        },
    }
    canonical = json.dumps(receipt, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    receipt["receipt_sha256"] = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    return receipt
