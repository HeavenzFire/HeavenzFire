"""Deterministic retrieval evaluation and optional local DuckDB ledger analytics."""
from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

from .ledger import EvidenceLedger


def evaluate_retrieval(
    rankings: Mapping[str, Sequence[str]],
    relevant: Mapping[str, Sequence[str] | set[str] | frozenset[str]],
    k: int = 10,
) -> dict[str, Any]:
    """Compute reproducible macro Recall@k, MRR@k, nDCG@k and hit-rate metrics.

    Input is compatible with exported MTEB/BEIR-style query rankings and qrels;
    this function does not download datasets or invoke a remote model.
    """
    if not isinstance(k, int) or isinstance(k, bool) or not 1 <= k <= 1000:
        raise ValueError("evaluation_k_must_be_between_1_and_1000")
    if not isinstance(rankings, Mapping) or not isinstance(relevant, Mapping):
        raise TypeError("rankings_and_relevant_must_be_mappings")
    if not rankings or set(rankings) != set(relevant):
        raise ValueError("evaluation_query_ids_must_match_and_be_non_empty")

    rows: list[dict[str, Any]] = []
    for query_id in sorted(rankings):
        ranked = rankings[query_id]
        gold = relevant[query_id]
        if not isinstance(query_id, str) or not query_id:
            raise ValueError("evaluation_query_id_invalid")
        if not isinstance(ranked, Sequence) or isinstance(ranked, (str, bytes)):
            raise ValueError("evaluation_ranking_must_be_a_sequence")
        if not isinstance(gold, (Sequence, set, frozenset)) or isinstance(gold, (str, bytes)):
            raise ValueError("evaluation_relevance_must_be_a_collection")
        if any(not isinstance(item, str) or not item for item in ranked):
            raise ValueError("evaluation_document_id_invalid")
        if len(set(ranked)) != len(ranked):
            raise ValueError("evaluation_ranking_contains_duplicate_document_ids")
        relevant_ids = set(gold)
        if not relevant_ids or any(not isinstance(item, str) or not item for item in relevant_ids):
            raise ValueError("evaluation_relevant_ids_must_be_non_empty_strings")

        top = list(ranked[:k])
        hits = [index + 1 for index, doc_id in enumerate(top) if doc_id in relevant_ids]
        recall = len(hits) / len(relevant_ids)
        reciprocal_rank = 1.0 / hits[0] if hits else 0.0
        dcg = sum(1.0 / __import__("math").log2(rank + 1) for rank in hits)
        ideal_hits = min(len(relevant_ids), k)
        idcg = sum(1.0 / __import__("math").log2(rank + 1) for rank in range(1, ideal_hits + 1))
        rows.append({
            "query_id": query_id,
            "recall_at_k": recall,
            "mrr_at_k": reciprocal_rank,
            "ndcg_at_k": dcg / idcg if idcg else 0.0,
            "hit_at_k": bool(hits),
            "relevant_count": len(relevant_ids),
            "retrieved_count": len(top),
        })

    count = len(rows)
    receipt: dict[str, Any] = {
        "schema": "heavenzfire.retrieval-evaluation.v1",
        "k": k,
        "query_count": count,
        "recall_at_k": sum(row["recall_at_k"] for row in rows) / count,
        "mrr_at_k": sum(row["mrr_at_k"] for row in rows) / count,
        "ndcg_at_k": sum(row["ndcg_at_k"] for row in rows) / count,
        "hit_rate_at_k": sum(row["hit_at_k"] for row in rows) / count,
        "per_query": rows,
        "benchmark_compatibility": "MTEB/BEIR-style exported rankings and qrels; no dataset download or inference implied",
    }
    canonical = json.dumps(receipt, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    receipt["receipt_sha256"] = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    return receipt


def duckdb_ledger_summary(ledger_path: str | Path) -> dict[str, Any]:
    """Summarize a verified local JSONL evidence ledger using optional DuckDB."""
    ledger = EvidenceLedger(ledger_path)
    if not ledger.verify():
        raise ValueError("evidence_ledger_integrity_verification_failed")
    try:
        import duckdb
    except ImportError as exc:
        raise RuntimeError("install requirements-knowledge-analytics.txt for DuckDB analytics") from exc

    records = ledger.records()
    rows = []
    for record in records:
        event = record.get("event") or {}
        rows.append((
            int(record["sequence"]),
            str(event.get("kind", "unknown")),
            str(event.get("lane", "")),
            str(event.get("provider", "")),
        ))
    connection = duckdb.connect(":memory:")
    try:
        connection.execute(
            "CREATE TABLE evidence(sequence BIGINT, kind VARCHAR, lane VARCHAR, provider VARCHAR)"
        )
        if rows:
            connection.executemany("INSERT INTO evidence VALUES (?, ?, ?, ?)", rows)
        counts = connection.execute(
            "SELECT kind, COUNT(*) AS records FROM evidence GROUP BY kind ORDER BY kind"
        ).fetchall()
        lanes = connection.execute(
            "SELECT lane, COUNT(*) AS records FROM evidence WHERE lane <> '' GROUP BY lane ORDER BY lane"
        ).fetchall()
        providers = connection.execute(
            "SELECT provider, COUNT(*) AS records FROM evidence WHERE provider <> '' GROUP BY provider ORDER BY provider"
        ).fetchall()
        return {
            "schema": "heavenzfire.duckdb-ledger-summary.v1",
            "engine": "duckdb",
            "engine_version": duckdb.__version__,
            "ledger_verified": True,
            "ledger_record_count": len(records),
            "ledger_tip_sha256": ledger.last_hash(),
            "event_counts": [{"kind": row[0], "records": int(row[1])} for row in counts],
            "lane_counts": [{"lane": row[0], "records": int(row[1])} for row in lanes],
            "provider_counts": [{"provider": row[0], "records": int(row[1])} for row in providers],
        }
    finally:
        connection.close()
