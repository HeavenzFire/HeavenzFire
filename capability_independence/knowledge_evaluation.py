"""Deterministic retrieval evaluation and optional local DuckDB ledger analytics."""
from __future__ import annotations

import hashlib
import json
import math
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

from .ledger import EvidenceLedger


def evaluate_retrieval(
    rankings: Mapping[str, Sequence[str]],
    relevant: Mapping[str, Sequence[str] | set[str] | frozenset[str] | Mapping[str, int | float]],
    k: int = 10,
) -> dict[str, Any]:
    """Compute reproducible macro Precision/Recall@k, MRR@k and graded nDCG@k.

    Accepts MTEB/BEIR-style exported ranked document IDs and binary or graded
    qrels. This scores supplied results; it does not download datasets or invoke
    a model, so benchmark provenance remains the caller's responsibility.
    """
    if not isinstance(k, int) or isinstance(k, bool) or not 1 <= k <= 1000:
        raise ValueError("evaluation_k_must_be_between_1_and_1000")
    if not isinstance(rankings, Mapping) or not isinstance(relevant, Mapping):
        raise TypeError("rankings_and_relevant_must_be_mappings")
    if not rankings or set(rankings) != set(relevant):
        raise ValueError("evaluation_query_ids_must_match_and_be_non_empty")
    if any(not isinstance(key, str) or not key for key in rankings):
        raise ValueError("evaluation_query_id_invalid")

    rows: list[dict[str, Any]] = []
    for query_id in sorted(rankings):
        ranked = rankings[query_id]
        gold = relevant[query_id]
        if not isinstance(ranked, Sequence) or isinstance(ranked, (str, bytes)):
            raise ValueError("evaluation_ranking_must_be_a_sequence")
        if any(not isinstance(item, str) or not item for item in ranked):
            raise ValueError("evaluation_document_id_invalid")
        if len(set(ranked)) != len(ranked):
            raise ValueError("evaluation_ranking_contains_duplicate_document_ids")

        if isinstance(gold, Mapping):
            relevance: dict[str, float] = {}
            for doc_id, score in gold.items():
                if (not isinstance(doc_id, str) or not doc_id or isinstance(score, bool)
                        or not isinstance(score, (int, float)) or not math.isfinite(float(score)) or score < 0):
                    raise ValueError("evaluation_graded_qrels_invalid")
                if score > 0:
                    relevance[doc_id] = float(score)
        elif isinstance(gold, (Sequence, set, frozenset)) and not isinstance(gold, (str, bytes)):
            if any(not isinstance(item, str) or not item for item in gold):
                raise ValueError("evaluation_relevant_ids_must_be_non_empty_strings")
            relevance = {doc_id: 1.0 for doc_id in gold}
        else:
            raise ValueError("evaluation_relevance_must_be_a_collection")
        if not relevance:
            raise ValueError("evaluation_relevant_ids_must_be_non_empty_strings")

        top = list(ranked[:k])
        hits = [index + 1 for index, doc_id in enumerate(top) if relevance.get(doc_id, 0.0) > 0]
        recall = len(hits) / len(relevance)
        precision = len(hits) / k
        reciprocal_rank = 1.0 / hits[0] if hits else 0.0
        dcg = sum((2.0 ** relevance[doc_id] - 1.0) / math.log2(rank + 1)
                  for rank, doc_id in enumerate(top, start=1) if relevance.get(doc_id, 0.0) > 0)
        ideal = sorted(relevance.values(), reverse=True)[:k]
        idcg = sum((2.0 ** score - 1.0) / math.log2(rank + 1)
                   for rank, score in enumerate(ideal, start=1))
        rows.append({
            "query_id": query_id,
            "precision_at_k": precision,
            "recall_at_k": recall,
            "mrr_at_k": reciprocal_rank,
            "ndcg_at_k": dcg / idcg if idcg else 0.0,
            "hit_at_k": bool(hits),
            "relevant_count": len(relevance),
            "retrieved_count": len(top),
        })

    count = len(rows)
    receipt: dict[str, Any] = {
        "schema": "heavenzfire.retrieval-evaluation.v1",
        "k": k,
        "query_count": count,
        "precision_at_k": sum(row["precision_at_k"] for row in rows) / count,
        "recall_at_k": sum(row["recall_at_k"] for row in rows) / count,
        "mrr_at_k": sum(row["mrr_at_k"] for row in rows) / count,
        "ndcg_at_k": sum(row["ndcg_at_k"] for row in rows) / count,
        "hit_rate_at_k": sum(row["hit_at_k"] for row in rows) / count,
        "per_query": rows,
        "benchmark_compatibility": "MTEB/BEIR-style exported rankings and binary or graded qrels; no dataset download or inference implied",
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
