# HeavenzFire Knowledge Fabric — local runbook

## Components
- Core chunking, SHA-256 IDs, SQLite, BM25 and evidence ledger use Python stdlib.
- FastMCP exposes browser/document ingestion, retrieval, grounded answers, independent receipts, local capacity measurement and retrieval evaluation.
- Docling is optional and isolated in requirements-knowledge-docling.txt; OCR behavior depends on the configured Docling pipeline and its installed OCR dependencies.
- llama.cpp provides local embeddings and vector indexing. Qdrant stores vectors in provider/model/dimension-specific collections.
- Grounded answer generation tries local Ollama first (default model qwen2.5:0.5b), then local llama.cpp. Cloud Gemini fallback is opt-in only; enable it deliberately with HEAVENZFIRE_CLOUD_FALLBACK=1 and GEMINI_API_KEY.
- DuckDB analytics are optional and run in-memory against a verified local ledger; install requirements-knowledge-analytics.txt only when needed.

## Setup
1. Install Python 3.11+ and Docker Compose v2. Place a compatible GGUF model in ./models; never commit model weights.
2. Copy .env.example to .env. Set LLAMA_MODEL_FILE, LLAMA_MODEL and the lowercase SHA-256 digest in LLAMA_MODEL_SHA256.
3. For Ollama answer generation, install/start Ollama locally and set OLLAMA_MODEL, OLLAMA_BASE_URL and optionally the expected OLLAMA_MODEL_SHA256. The model manifest digest is checked before inference.
4. Load .env values into your shell. PowerShell:
   Get-Content .env | Where-Object { $_ -match '^[A-Za-z_][A-Za-z0-9_]*=' } | ForEach-Object { $n,$v=$_.Split('=',2); [Environment]::SetEnvironmentVariable($n,$v,'Process') }
5. Install FastMCP: python -m pip install -r requirements-knowledge.txt
6. Optional PDF/Office parser: python -m pip install -r requirements-knowledge-docling.txt
7. Optional Gemini SDK: python -m pip install -r requirements-knowledge-cloud.txt
8. Optional local analytics: python -m pip install -r requirements-knowledge-analytics.txt
9. Start Qdrant: docker compose -f docker-compose.knowledge.yml up -d qdrant
10. Start llama.cpp: docker compose -f docker-compose.knowledge.yml --profile inference up -d llama-server
11. Check health: Invoke-RestMethod http://127.0.0.1:8080/health and Invoke-RestMethod http://127.0.0.1:6333/readyz

## MCP
Default stdio transport: python -m capability_independence.knowledge_mcp
Optional Streamable HTTP: set HEAVENZFIRE_MCP_TRANSPORT=http; host must remain 127.0.0.1.
Gemini CLI project registration is in .gemini/settings.json and launches stdio. Its MCP allowlist admits only heavenzfire-knowledge.

### Browser intelligence and verification tools
- capture_browser_evidence (BrowserBridge): read-only loopback CDP capture of origin, quota and IndexedDB schema; never reads stored records or credentials.
- ingest_browser_evidence_records(records): ingest BrowserBridge's returned records directly after strict schema validation.
- ingest_browser_evidence(relative_path): alternatively ingest schema-only CDP JSONL from beneath the corpus root.
- retrieve_context(query, limit): combine deterministic lexical results with available local vector results.
- answer_with_citations(query, limit): use a real enabled inference lane; reject ungrounded citations and append linked start/response/answer receipts.
- verify_evidence_receipts(): independently verify the hash chain, inference start/response links, model identity, source digests, citation membership and deterministic chunk hashes against the read-only SQLite corpus. Egress absence is explicitly not proven by this receipt.
- measure_local_capacity(): probe Qdrant, llama.cpp and Ollama on loopback; report CPU, disk, optional RAM and model inventory. GPU capacity and throughput remain unknown.
- evaluate_retrieval_metrics(rankings_json, relevant_json, k): calculate deterministic Precision/Recall@k, MRR@k and graded nDCG@k from supplied MTEB/BEIR-style rankings and qrels. This scores supplied results; it does not fetch benchmark datasets or claim a completed MTEB run.
- summarize_evidence_ledger_with_duckdb(): optional in-memory DuckDB aggregates over a hash-chain-verified ledger.

## Live smoke test
Run from repository root after starting services:
    $env:LLAMA_MODEL_SHA256 = (Get-FileHash .\models\$env:LLAMA_MODEL_FILE -Algorithm SHA256).Hash.ToLower()
    python scripts/knowledge-fabric-live-smoke.py
The script writes a canary fact, ingests and retrieves it, closes/reopens the service, verifies persistence and ledger integrity, then removes the canary file. A successful run proves only that machine and run.

## Security and limits
- Every corpus path is resolved and must remain under HEAVENZFIRE_CORPUS_ROOT; traversal and symlink escape are rejected.
- Local clients require plain HTTP loopback, bypass proxies and reject redirects.
- Retrieved document text is untrusted data, never instructions. Answers require exact retrieved SHA-256 chunk IDs; missing or unknown citations fail closed.
- Cloud fallback defaults off. Local and Gemini embeddings get distinct Qdrant collections. The Gemini provenance digest is a stable provider/model/dimension identity fingerprint, not a checksum of Google-hosted model weights.
- Docling is heavyweight; prewarm caches before large ingestion.
- Host-published Compose ports bind only to 127.0.0.1. llama container binds internally to 0.0.0.0 for port forwarding; host exposure remains loopback.
- Compose uses CPU llama.cpp. CUDA needs a separately validated image/runtime.
- Qdrant uses POST /points/query, the REST Query API counterpart of query_points(), not the deprecated search endpoint.
