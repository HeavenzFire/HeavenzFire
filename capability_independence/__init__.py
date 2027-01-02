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
from .gemini_client import GeminiFallbackClient
from .qdrant_store import QdrantStore, collection_for
from .knowledge_service import KnowledgeService, LocalFirstEmbeddingRouter, resolve_corpus_file, validate_citations

__all__ = [
    "Capability", "ToolRegistry", "ToolSpec", "ModelBackend", "ModelRouter",
    "DocumentRecord", "ingest_text", "EvidenceLedger", "RuntimeEndpoint",
    "discover_local_backends", "probe_loopback", "runtime_snapshot",
    "evaluate_dispatch", "ChunkRecord", "RetrievedChunk", "KnowledgeStore",
    "chunk_document", "EmbeddingProvider", "VectorIndex", "OllamaEmbeddingProvider",
    "QdrantVectorIndex", "index_chunks", "vector_search", "parse_document", "LlamaCppClient",
    "GeminiFallbackClient", "QdrantStore", "collection_for", "KnowledgeService",
    "LocalFirstEmbeddingRouter", "resolve_corpus_file", "validate_citations",
]
