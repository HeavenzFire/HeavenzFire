"""Capability Independence Layer: local-first, policy-gated capability primitives."""
from .registry import Capability, ToolRegistry, ToolSpec
from .models import ModelBackend, ModelRouter
from .ingest import DocumentRecord, ingest_text
from .ledger import EvidenceLedger
from .runtime import RuntimeEndpoint, discover_local_backends, probe_loopback, runtime_snapshot
from .worker_gate import evaluate_dispatch
from .knowledge import (ChunkRecord, RetrievedChunk, KnowledgeStore, chunk_document,
                        EmbeddingProvider, VectorIndex, OllamaEmbeddingProvider,
                        QdrantVectorIndex, index_chunks, vector_search)
from .docling_parser import parse_document
from .llama_client import LlamaCppClient
from .ollama_client import OllamaChatClient
from .gemini_client import GeminiFallbackClient
from .qdrant_store import QdrantStore, collection_for
from .knowledge_service import KnowledgeService, LocalFirstEmbeddingRouter, resolve_corpus_file, validate_citations
from .knowledge_capacity import capacity_snapshot
from .knowledge_evaluation import evaluate_retrieval, duckdb_ledger_summary
from .knowledge_receipts import build_evidence_receipt, verify_brain_receipts
from .diffusion_online import RemoteSGLangDiffusionProvider, remote_provider_from_environment

__all__ = [
    "Capability", "ToolRegistry", "ToolSpec", "ModelBackend", "ModelRouter",
    "DocumentRecord", "ingest_text", "EvidenceLedger", "RuntimeEndpoint",
    "discover_local_backends", "probe_loopback", "runtime_snapshot",
    "evaluate_dispatch", "ChunkRecord", "RetrievedChunk", "KnowledgeStore",
    "chunk_document", "EmbeddingProvider", "VectorIndex", "OllamaEmbeddingProvider",
    "QdrantVectorIndex", "index_chunks", "vector_search", "parse_document", "LlamaCppClient", "OllamaChatClient",
    "GeminiFallbackClient", "QdrantStore", "collection_for", "KnowledgeService",
    "LocalFirstEmbeddingRouter", "resolve_corpus_file", "validate_citations",
    "capacity_snapshot", "evaluate_retrieval", "duckdb_ledger_summary",
    "build_evidence_receipt", "verify_brain_receipts",
    "RemoteSGLangDiffusionProvider", "remote_provider_from_environment",
]
