# HeavenzFire Sovereign Model Gateway

Local-first OpenAI-compatible gateway routing requests to Ollama or a vLLM server. No telemetry, analytics, cloud dependency, or prompt logging.

## Run
Requires Python 3.10+; no third-party Python packages.
    cd services/model-serving
    python server.py

Default listener: http://127.0.0.1:8765. Non-loopback binding is refused unless explicitly enabled.

## Providers and configuration
- Ollama: http://127.0.0.1:11434 (HF_OLLAMA_URL)
- vLLM OpenAI-compatible API: http://127.0.0.1:8000 (HF_VLLM_URL)
- HF_DEFAULT_PROVIDER=ollama or vllm
- HF_SERVING_TIMEOUT_SECONDS=60
- HF_SERVING_MAX_BODY_BYTES=2097152
- Optional bearer token: HF_SERVING_API_TOKEN
- Remote upstream/bind opt-in: HF_SERVING_ALLOW_REMOTE=1

Model prefixes select a provider: ollama/qwen2.5:3b or vllm/meta-llama/Llama-3.1-8B-Instruct. Unprefixed names use the default provider. No automatic model downloads or silent provider fallback.

## API
- GET /healthz: provider availability and latency.
- GET /v1/models: namespaced model discovery.
- POST /v1/chat/completions: OpenAI-compatible chat. Ollama requests translate to /api/chat; vLLM requests pass through to /v1/chat/completions.

Example:
    curl http://127.0.0.1:8765/v1/chat/completions -H "Content-Type: application/json" -d '{"model":"ollama/qwen2.5:3b","messages":[{"role":"user","content":"Hello"}],"stream":false}'

Streaming is not advertised; use stream:false for consistent behavior.

## Tests and live evaluation
    python -m unittest -v
    python evaluate.py --model ollama/qwen2.5:3b
    python evaluate.py --model vllm/local-model

The live evaluator checks gateway health, model discovery, and a non-empty completion. A single smoke prompt is not a semantic-quality benchmark; a versioned task set and scoring rubric are still required for model selection.

## UnifiedField integration
Configure the UnifiedField model client with base URL http://127.0.0.1:8765/v1 and use namespaced IDs returned by /v1/models. Keep the listener on loopback. Do not expose the port publicly.

## Operational boundaries
- No telemetry, prompt persistence, remote inference, or automatic downloads.
- No implicit provider fallback; outages surface as upstream errors.
- Health output contains provider names, model counts, and latency only.
- Optional bearer auth is recommended on multi-user hosts.
- GPU/CPU/RAM quotas and per-model concurrency limits remain deployment-level work requiring measurement on target hardware.
