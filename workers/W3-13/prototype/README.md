# W3-13.1 — Sovereign Inference Prototype

Dependency-free Node.js prototype for local Ollama chat/routing, embeddings, cosine reranking, Ed25519-signed hash-chained events, and adapters for the existing UnifiedField fabric, PeerLink controller API, and Sophia Room runtime.

- Loopback-only router; default port 8765, override with HF_ROUTER_PORT. Existing protected listener on 8765 must not be disturbed; use an ephemeral port for tests.
- Ollama endpoint constrained to loopback HTTP; default 127.0.0.1:11434. No model pulls, cloud fallback, model-output execution, or telemetry.
- UnifiedField adapter targets the documented OpenAI-compatible API at 127.0.0.1:11820; it is a client adapter and does not bind, replace, or reconfigure the fabric.
- PeerLink adapter uses the existing bearer-authenticated controller task API at 127.0.0.1:18990. The hub's health preflight plus authenticated submit/poll contract are tested with mocks; live peer availability is not implied.
- Sophia adapter accepts the existing in-process Sophia Room runtime, checks its schema and evidence ledger, and requires physical actuation to remain disabled. The repository Sophia Room module has no HTTP handshake endpoint; this is explicitly an in-process contract handshake, not a network handshake.
- Router task ledger is Ed25519 signed and SHA-256 hash chained, using a separate .ed25519.jsonl default file to preserve the legacy unsigned journal. Private key is generated locally and stored mode 0600 outside source control; HF_LEDGER_PRIVATE_KEY and HF_LEDGER_PUBLIC_KEY can override key paths. The public key is embedded in records; pin key_id out of band when a trusted identity is required. Key loss means a new ledger identity; never commit private keys.
- Embedding rerank is cosine similarity, not a cross-encoder.

Run: npm test; synthetic mock benchmark: npm run benchmark; start only on a free loopback port, e.g. HF_ROUTER_PORT=0 node index.cjs (port 0 requests OS allocation).

Tests use deterministic mock Ollama, fabric, PeerLink, and Sophia contracts. They do not prove live model inference, live fabric routing, live PeerLink peer registration/task execution, network Sophia handshake, hardware fit, VRAM, thermal performance, or zero-egress packet capture. CI benchmark is synthetic HTTP/router overhead only; see BENCHMARKS.md.
