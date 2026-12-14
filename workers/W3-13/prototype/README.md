# W3-13.1 — Sovereign Inference Prototype

Dependency-free Node.js prototype for local Ollama chat, local embeddings, embedding-cosine reranking, and a hash-chained heavenzfire.event.v1 JSONL ledger.

- Loopback-only bind; default port 8765, override with HF_ROUTER_PORT.
- Ollama endpoint constrained to loopback HTTP; default 127.0.0.1:11434.
- No model pulls, cloud APIs, remote fallback, model-output execution, or telemetry.
- HF_CHAT_MODEL defaults to qwen2.5:3b. Set HF_EMBED_MODEL to an installed Ollama embedding model.
- Ledger stores model/task IDs, status, metrics, and output hashes—not prompt or output text.
- Ledger is SHA-256 hash-chained, not digitally signed; Ed25519 signing/key custody remain.
- Reranking is embedding cosine similarity, not a cross-encoder.
- Standalone prototype; PeerLink/Sophia integration and live UnifiedField integration are not implemented.
- Existing repo evidence says port 8765 is occupied by a protected research listener. Do not kill/replace it. Test on an ephemeral/free port and integrate through existing fabric 127.0.0.1:11820 after approval.

Run: npm test; then HF_CHAT_MODEL=qwen2.5:3b HF_EMBED_MODEL=<installed-model> node index.cjs

API: GET /healthz, GET /readyz, GET /v1/models, POST /v1/tasks, POST /v1/embeddings, POST /v1/rerank.

Tests use a deterministic fake Ollama HTTP server. They do not prove real model execution, hardware fit, live port availability, PeerLink, Sophia, or zero-egress packet capture.
