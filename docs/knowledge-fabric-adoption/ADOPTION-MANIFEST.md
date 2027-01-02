# HeavenzFire Knowledge Fabric — Adoption Manifest

**Reviewed:** 2027-01-02  
**Repository:** HeavenzFire/HeavenzFire  
**Base commit:** 0fc71c58e439072027eeeecb25730163a05165e5  
**Branch:** docs/knowledge-fabric-adoption-20270102  
**Scope:** RAG, document ingestion/OCR, embeddings, vector/hybrid retrieval, graph memory, search/crawling, ETL and evaluation.  
**Decision status:** Proposed adoption plan; no third-party code or runtime dependencies installed.

## 1. Executive decision

Extend the existing `heavenzfire.knowledge.v1` direction with replaceable, local-first adapters. Preserve current text ingestion, the hash-chained evidence ledger, local model routing, capability grants and graph prototypes. Do not replace these foundations or add a second general-purpose orchestrator.

**First implementation slice:** Docling adapter + local embedding contract + Qdrant adapter + DuckDB corpus/evaluation staging + MTEB-based independent evaluation. Haystack is an optional pipeline composition layer after those contracts stabilize.

**Do not install all candidates.** Select one primary vector backend (Qdrant initially; LanceDB as embedded alternative), one memory/temporal graph implementation after comparison (Graphiti vs Cognee), and one crawler path (Scrapy first; Firecrawl is AGPL and isolated-only).

## 2. Existing HeavenzFire capability audit

| Existing source | Verified current behavior | Gap / disposition |
|---|---|---|
| `capability_independence/ingest.py` | Normalizes UTF-8 text, limits input to 2 MB, maps a small set of extensions, computes SHA-256 | Preserve as the deterministic text baseline; add parser adapter, chunker and extraction provenance. Not PDF/OCR or embeddings. |
| `capability_independence/ledger.py` | Append-only JSONL records with sequence, previous hash, record hash and full-chain verification | Preserve as evidence ledger; it is not a searchable document store or vector index. |
| `capability_independence/models.py` | Deterministic selection among explicitly available backends | Extend through a distinct embedding capability; do not treat chat availability as embedding availability. |
| `capability_independence/runtime.py` | Bounded HTTP probes restricted to loopback; discovers Ollama and llama.cpp inventories | Good local-runtime boundary; no embedding endpoint/model qualification or vector database health adapter yet. |
| `capability_independence/registry.py` | Fail-closed tool grants including text extraction, model inference, browser and network reads | Add a knowledge adapter capability only through a separately reviewed contract; network access remains denied by default. |
| `knowledge_graph.py` | Basic NetworkX pickle loader and typed-node query | Prototype only; no visible temporal validity, provenance, graph update policy or hybrid retrieval contract. |
| `UnifiedField/integrations/registry.json` | Shared adapter registry; inspected entries do not include a knowledge/RAG adapter | Add a knowledge adapter entry only after its contract and implementation exist. |
| `UnifiedField/knowledge-base/DOMAIN-INTEGRATION-MAP.md` | Already defines `heavenzfire.knowledge.v1` for source ingestion, chunking, citation, versioned index and provenance | Reuse this as the canonical integration point; this manifest refines rather than competes with it. |
| `UnifiedField/QuantumLab/HeavenzFire-DigitalBrain-Server.cjs` (described by the integration map) | 64-node sampled graph prototype and JSONL memory | Preserve as a distinct prototype; do not relabel it as production long-term memory or a knowledge graph database. |

**Audit conclusion:** there is deterministic text ingestion, evidence persistence, local inference routing and prototype graph/memory behavior. There is not yet verified end-to-end PDF/OCR ingestion, chunking, embeddings, vector retrieval, hybrid retrieval or a production temporal knowledge graph. This is the gap the adoption work should fill.

## 3. Candidate register (repository metadata checked 2027-01-02)

License labels below use GitHub repository metadata unless explicitly noted. Repository licenses do not automatically cover downloaded model weights, datasets, optional integrations, or hosted products. Last-push dates are activity signals, not proof of release quality or maintenance commitments.

| # | Project | Capability | Repository | License | Last push observed | HeavenzFire integration | Priority | Risk |
| 1 | Docling | PDF/Office/image document parsing and structured layout extraction | [docling-project/docling](https://github.com/docling-project/docling) | MIT | 2027-01-01 | Knowledge ingestion adapter; preserve parser output and extraction warnings | P0 | Model weights and optional integrations have separate licenses; CPU/GPU and document-bomb limits; verify local-only mode. |
| 2 | Qdrant | Vector similarity, filtering, sparse/dense hybrid retrieval | [qdrant/qdrant](https://github.com/qdrant/qdrant) | Apache-2.0 | 2026-12-31 | Primary isolated vector-index service behind heavenzfire.knowledge.v1 | P0 | Storage/backup/upgrade burden; do not expose unauthenticated ports; measure hybrid recall. |
| 3 | Haystack | Composable RAG pipelines, routing, retrieval and evaluation | [deepset-ai/haystack](https://github.com/deepset-ai/haystack) | Apache-2.0 | 2027-01-01 | Optional orchestration layer above existing model router and retrieval adapters | P0 | Integration ecosystem has independent dependencies/licenses; disable telemetry and hosted defaults; avoid second agent runtime. |
| 4 | DuckDB | Embedded analytical SQL over local files and columnar datasets | [duckdb/duckdb](https://github.com/duckdb/duckdb) | MIT | 2026-12-31 | Local evidence analytics, corpus manifests, benchmark results and ETL staging | P0 | Analytical engine, not transactional multi-writer service; constrain extensions and file access. |
| 5 | MTEB | Embedding and retrieval benchmark suite | [embeddings-benchmark/mteb](https://github.com/embeddings-benchmark/mteb) | Apache-2.0 | 2027-01-02 | Muse independent evaluation of local embedding models and retrieval configurations | P0 | Benchmark suites are large; benchmark score is not domain proof; dataset licenses and sensitive data need review. |
| 6 | Graphiti | Temporal knowledge graph with entity relationships and fact history | [getzep/graphiti](https://github.com/getzep/graphiti) | Apache-2.0 | 2027-01-02 | Candidate temporal/provenance graph adapter; compare with existing JSONL and graph prototypes | P1 | Requires graph storage and extraction models; audit telemetry and provider defaults; temporal correctness needs tests. |
| 7 | Cognee | Agent memory, graph construction and retrieval | [topoteretes/cognee](https://github.com/topoteretes/cognee) | Apache-2.0 | 2027-01-01 | Candidate memory adapter; benchmark against Graphiti before selecting one | P1 | Broad dependency surface; storage/model connectors and optional hosted services need explicit isolation. |
| 8 | LightRAG | Graph-enhanced RAG with entity and relation extraction | [HKUDS/LightRAG](https://github.com/HKUDS/LightRAG) | MIT | 2026-12-31 | Independent graph-RAG benchmark implementation, not the default production store | P1 | LLM extraction errors can poison graph; test source attribution, update and deletion semantics. |
| 9 | SearXNG | Self-hosted metasearch aggregation | [searxng/searxng](https://github.com/searxng/searxng) | AGPL-3.0 | 2027-01-02 | PeerLink search provider behind explicit outbound-engine allowlist | P1 | AGPL obligations; each upstream search engine is an external egress path with rate limits and terms. |
| 10 | Scrapy | Structured, extensible web crawling and extraction | [scrapy/scrapy](https://github.com/scrapy/scrapy) | BSD-3-Clause | 2027-01-02 | Isolated crawler workers feeding source snapshots into existing deterministic ingestion | P1 | Robots/terms and rate limits; SSRF, hostile HTML and untrusted downloads require sandboxing. |
| 11 | LanceDB | Embedded vector and multimodal retrieval | [lancedb/lancedb](https://github.com/lancedb/lancedb) | Apache-2.0 | 2027-01-02 | Alternative embedded/offline vector backend for low-resource and single-node deployments | P1 | Do not deploy alongside Qdrant by default; compare durability, filtering, concurrency and memory. |
| 12 | PaddleOCR | Multilingual OCR and document structure extraction | [PaddlePaddle/PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) | Apache-2.0 | 2026-12-03 | Optional OCR fallback behind Docling ingestion interface | P1 | Model-weight licenses may differ; large models and GPU/CPU memory costs; last repository push observed Dec 3. |
| 13 | RAGFlow | Integrated document parsing, chunking and RAG engine | [infiniflow/ragflow](https://github.com/infiniflow/ragflow) | Apache-2.0 | 2027-01-01 | Reference implementation and integration benchmark; do not duplicate Haystack plus Docling initially | P2 | Heavy multi-service deployment; overlapping product surface and resource requirements. |
| 14 | pgvector | Vector search inside PostgreSQL | [pgvector/pgvector](https://github.com/pgvector/pgvector) | PostgreSQL License (LICENSE file verified; GitHub SPDX metadata returned NOASSERTION) | 2026-12-30 | Future option if PostgreSQL is already operated as a trusted data service | P2 | No PostgreSQL deployment verified in this audit; index tuning and database coupling; retain license text. |
| 15 | OpenSearch | Distributed full-text, vector and hybrid search | [opensearch-project/OpenSearch](https://github.com/opensearch-project/OpenSearch) | Apache-2.0 | 2026-12-30 | Scale-out search alternative only if Qdrant plus local text search become insufficient | P2 | High memory/operations footprint; overlaps multiple narrower services. |
| 16 | Unstructured | Document partitioning, preprocessing and ETL | [Unstructured-IO/unstructured](https://github.com/Unstructured-IO/unstructured) | Apache-2.0 (GitHub repository metadata) | 2027-01-02 | Alternative ingestion adapter for formats Docling does not cover | P2 | Hosted Platform is separate from OSS library; confirm per-package/model licenses and prevent cloud fallback. |
| 17 | Mem0 | Persistent user and agent memory | [mem0ai/mem0](https://github.com/mem0ai/mem0) | Apache-2.0 | 2027-01-01 | Memory benchmark candidate; compare with Cognee and Graphiti, do not install all three | P2 | Potentially overlaps existing memory ledger; memory extraction can retain false or sensitive facts. |
| 18 | Firecrawl | Web crawling, scraping, extraction and MCP interface | [firecrawl/firecrawl](https://github.com/firecrawl/firecrawl) | AGPL-3.0 (root LICENSE verified) | 2027-01-02 | Optional isolated crawling service behind explicit approval and egress policy | P2 | AGPL network-copyleft obligations; cloud product and OSS self-hosted behavior differ; SSRF and egress risk. |
| 19 | Dagster | Data asset orchestration, lineage and scheduled pipelines | [dagster-io/dagster](https://github.com/dagster-io/dagster) | Apache-2.0 | 2027-01-02 | Future scheduled ingestion/ETL orchestration if existing task scheduler proves insufficient | P2 | Adds another orchestrator and operational database; do not duplicate AgentHive scheduling. |
| 20 | marimo | Reactive Python notebooks and deployable data apps | [marimo-team/marimo](https://github.com/marimo-team/marimo) | Apache-2.0 | 2026-12-31 | Research-only reproducible embedding, corpus and retrieval evaluation workspace | P2 | Notebook execution is code execution; isolate kernels, file access and network access. |

## 4. Ranked first-ten adoption sequence

1. **Docling** — Canonical structured document ingestion; keep normalized source text and extraction provenance. [Repository](https://github.com/docling-project/docling).
2. **Qdrant** — First dedicated vector backend; run as an isolated local service with explicit persistence and backup. [Repository](https://github.com/qdrant/qdrant).
3. **Haystack** — Composable retrieval pipeline; integrate above our existing model router, not as a replacement orchestrator. [Repository](https://github.com/deepset-ai/haystack).
4. **DuckDB** — Local analytics and corpus/evaluation staging without introducing a server. [Repository](https://github.com/duckdb/duckdb).
5. **MTEB** — Independent model and retrieval evaluation before choosing embeddings. [Repository](https://github.com/embeddings-benchmark/mteb).
6. **Graphiti** — Temporal fact/provenance graph candidate; prototype only until graph-store and telemetry gates pass. [Repository](https://github.com/getzep/graphiti).
7. **Cognee** — Agent-memory candidate; benchmark against Graphiti and current JSONL memory before choosing. [Repository](https://github.com/topoteretes/cognee).
8. **LightRAG** — Independent graph-RAG comparison; keep as evaluation implementation until citation fidelity is measured. [Repository](https://github.com/HKUDS/LightRAG).
9. **SearXNG** — Self-hosted search provider; isolate AGPL service and strictly control outbound engines. [Repository](https://github.com/searxng/searxng).
10. **Scrapy** — Permissively licensed crawler worker; sandbox and feed captured pages through deterministic ingestion. [Repository](https://github.com/scrapy/scrapy).

## 5. Proposed adapter and data contracts

Use the existing `heavenzfire.knowledge.v1` boundary. Keep providers replaceable and keep model execution separate from storage.

Minimum operations:
- `ingest(source, policy) -> source_record`
- `parse(source_record) -> normalized_document`
- `chunk(normalized_document, chunker_version) -> chunks`
- `embed(chunks, model_id, model_digest) -> vectors`
- `index(chunks, vectors, index_profile) -> index_receipt`
- `retrieve(query, filters, retrieval_profile) -> ranked_evidence`
- `get_evidence(evidence_id) -> source_span + provenance`
- `health() / describeCapabilities() / getEvidence(taskId)`

Required provenance:
- source URI or local origin, acquisition timestamp and capture method;
- raw-source SHA-256 and normalized-content SHA-256;
- parser/chunker version and extraction warnings;
- chunk ID deterministically derived from source digest, chunker version/config and span;
- embedding model identifier, immutable model digest and model/weight license;
- index profile/version, retrieval parameters and returned rank/score;
- exact source span/page/character offsets for every citation;
- retention/consent classification and any redaction performed.

No generated answer may manufacture a citation. A retrieval result must resolve to a stored source span and source digest. Preserve source snapshots when legally and operationally permitted; do not silently overwrite changed documents.

## 6. Zero-capital, sovereignty and safety gates

1. No paid hosted APIs, paid trials, billing activation or cloud fallback.
2. Egress-default-deny. Local inference, local embedding and local storage are the default. Search/crawling are separately approved external acquisition paths, not silently bundled into RAG.
3. Disable telemetry and analytics where supported; inspect source and runtime network behavior rather than trusting configuration names.
4. Treat crawled pages, PDFs, OCR text, metadata and model output as untrusted input. Sandbox parsers/crawlers, cap file size, decompression ratio, pages, time and memory.
5. No secrets or credentials in the manifest, logs, fixtures or model prompts.
6. Separate source license, model-weight license, dataset license and optional connector license. Do not copy AGPL source into the core by default.
7. Keep Firecrawl and SearXNG as separately deployable AGPL services unless a legal review approves another use. Scrapy is the first crawler candidate.
8. Keep sensitive/pediatric data out of third-party hosted systems and public benchmark corpora. Synthetic fixtures only for CI.
9. Every source and derived chunk must retain provenance and deletion/retention policy; graph facts must retain source evidence and temporal validity.
10. No production claims until actual local runtime, persistence/restart, zero-egress, citation and recovery tests pass.

## 7. License and maintenance exceptions

- **Docling:** GitHub reports MIT (correcting the earlier preliminary classification); inspect each model/weight and optional integration separately.
- **pgvector:** GitHub API returned `NOASSERTION`; the repository's `LICENSE` file was fetched and contains the PostgreSQL License text. Keep that license file and obtain legal review before redistribution if needed.
- **Firecrawl:** root `LICENSE` is AGPL-3.0. Treat as an isolated service; no code vendoring in core without explicit license review.
- **SearXNG:** repository metadata reports AGPL-3.0; also account for outbound search-engine terms and egress.
- **Unstructured:** GitHub repository metadata reports Apache-2.0; hosted Platform is a separate product and per-package/model dependencies still need review.
- **PaddleOCR:** GitHub metadata reports Apache-2.0; model weights and downstream assets need separate license review. Last push observed 2026-12-03, older than the other actively updated candidates.
- **Deferred:** `allenai/olmocr` reports Apache-2.0 but its repository metadata showed last push 2026-03-25 and its 7B vision-language model is a poor fit for the current 4 GB GPU / 8 GB RAM host. Reconsider only after fresh maintenance and resource evidence.

## 8. Implementation plan and acceptance gates

| Stage | Work | Acceptance evidence |
|---|---|---|
| A — contracts | Specify knowledge adapter schema, provenance model and deterministic IDs | JSON Schema validation; negative tests for missing provenance, invalid digests and unsupported media |
| B — ingestion | Add Docling behind the existing text-ingest interface; retain original bytes and parser warnings | Synthetic PDF/Office/image fixtures; repeat-run determinism; size/page/time limits |
| C — embeddings/index | Add explicit local embedding provider contract and Qdrant adapter | Real local embedding call; persistent index survives restart; no external egress; source-span resolution |
| D — analytics/evaluation | Use DuckDB for corpus metadata and MTEB for model comparison | Reproducible benchmark manifest, dataset license records, recall/precision/latency and memory measurements |
| E — orchestration | Evaluate Haystack as optional pipeline composition | Same corpus/query suite compared against direct adapters; no duplicate scheduler or model router |
| F — memory/graph | Compare Graphiti, Cognee and LightRAG on the same synthetic fact-history corpus | Temporal update/retraction correctness, provenance coverage, citation accuracy, graph growth and recovery |
| G — acquisition | Add Scrapy worker; separately evaluate SearXNG and Firecrawl | Explicit destination allowlist, robots/terms handling, SSRF tests, rate caps and network-deny tests |

**Do not proceed to the next stage because a package installs.** Each stage requires measured outputs and independently reviewable receipts. A registered adapter or green unit test is not evidence of a working end-to-end service.

## 9. Decision ledger

| Decision | Status | Rationale |
|---|---|---|
| Reuse `heavenzfire.knowledge.v1` | Proposed | Existing domain map already defines it |
| Preserve text ingestion and hash-chain ledger | Adopt | Existing deterministic local foundations |
| Docling first parser | Recommended | MIT source license, broad structured document support |
| Qdrant first vector backend | Recommended | Dedicated Apache-2.0 self-hostable service |
| LanceDB alternative, not simultaneous default | Recommended | Embedded/offline profile |
| Haystack optional orchestration | Conditional | Avoid duplicate AgentHive/model routing |
| Graphiti vs Cognee | Unresolved comparison | Choose only after same-corpus tests |
| Firecrawl | Restricted candidate | AGPL and external crawling surface |
| No production dependency installation in this change | Enforced | This change is a reviewable adoption manifest only |

## 10. Evidence and limitations

- Repository baseline inspected at commit `0fc71c58e439072027eeeecb25730163a05165e5`.
- Root `AGENTS.md`, integration registry, domain integration map, ingestion, ledger, model router, loopback runtime, capability registry and graph loader inspected.
- Third-party repository metadata (license identifier, default branch, archived flag and last-push timestamp) queried on 2027-01-02.
- Specific license text fetched for pgvector and Firecrawl; pgvector's API license field was not asserted, so the manifest records the file-based finding.
- No dependencies installed; no application code changed; no tests or CI run; no runtime or zero-egress behavior claimed.

## 11. Implementation checkpoint — 2027-01-02

**Branch:** `docs/knowledge-fabric-adoption-20270102`  
**Implementation HEAD at checkpoint:** `908966ff5523081f6b64834476a2f0eb39a8d6f5`

Implemented in this branch:
- `capability_independence/knowledge.py`: deterministic character-window chunking, stable SHA-256 chunk IDs, exact source offsets, persistent SQLite corpus, BM25 lexical retrieval, source citation metadata, optional evidence-ledger receipt, and provider-neutral embedding/vector-index protocols.
- `tests/test_knowledge.py`: chunk determinism, exact spans, invalid settings, empty documents, digest tampering, idempotent ingestion, lexical retrieval, ledger verification and SQLite restart recovery.
- `.github/workflows/knowledge-fabric-tests.yml`: Python 3.12 CI job for the new tests and existing capability tests.
- `capability_independence/__init__.py`: public exports for knowledge primitives.

**Observed CI:** workflow run `53298948611` executed 31 tests: 30 passed and 1 failed. The failure exposed overlap starting inside a word. The chunker was corrected to advance overlap to a whitespace boundary, and the assertion was narrowed to the actual lexical retrieval contract. A subsequent CI run for the corrected HEAD has not been observed; therefore the corrected code is **not CI-verified**.

**Not implemented or verified yet:** Docling/PDF/OCR adapter, live Ollama embedding calls, concrete Qdrant HTTP adapter, DuckDB integration, MTEB execution, graph-memory selection, crawler integration, real local-service persistence/restart, and independent zero-egress testing. The current BM25 store is a working lexical baseline, not semantic vector RAG.

No dependencies were installed. No main-branch writes, merges, pull requests, publication, external outreach or spending occurred.

## 12. Vector adapter implementation checkpoint — 2027-01-02

Additional implementation now present:
- `OllamaEmbeddingProvider`: local-only `/api/embed` client, checks the requested model name and manifest digest against the local `/api/tags` inventory before embedding, rejects external URLs/redirects, validates finite vectors and consistent dimensions.
- `QdrantVectorIndex`: local-only collection creation, deterministic UUID mapping from SHA-256 chunk IDs, upsert and vector query; requires source span, source digest, chunker version, embedding model ID and model digest in every point payload.
- `index_chunks` and `vector_search`: compose embedding and vector-index contracts while retaining source/model provenance.
- Adapter tests cover the HTTP contract using an in-process protocol fixture. **These are contract tests, not live Ollama/Qdrant service tests.**

### CI evidence and exact boundary

- Workflow run `53299336538`, commit `f54681a156beccdb0bebd1927fe2a1f589d77d6c`: **35 tests passed, 0 failed**; GitHub Actions job conclusion `success`.
- That successful run predates the subsequent model-manifest verification, mandatory Qdrant provenance validation, `index_chunks`/`vector_search` additions and two extra adapter tests.
- The latest code HEAD at the time of this note is `78a6490050c11377b3ea5e8611bb6719e5d606e2`. No CI run for that latest HEAD has been observed. The latest additions must therefore remain **unverified** until rerun.
- The test job ran on GitHub-hosted Ubuntu/Python 3.12. It did not contact the user's local Ollama or Qdrant services, and does not establish zero-egress behavior on the user's workstation.

Still outstanding: Docling parser integration, DuckDB staging, MTEB execution, graph-memory comparison, crawler adapter, actual local service configuration, live model/collection digest receipts, persistence/restart on the target workstation, and independent egress-deny verification.
