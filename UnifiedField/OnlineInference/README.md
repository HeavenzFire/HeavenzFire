# HeavenzFire Online Inference Gateway

Loopback-only gateway for hosted OpenAI-compatible inference. Model weights stay with the provider; this PC routes requests and receives completions.

GitHub Models is not a target: GitHub retired its inference API on July 30, 2026. This gateway supports providers exposing HTTPS POST /chat/completions. Provider endpoint and authentication must match the adapter.

## Configuration

Set values in the gateway process environment or a protected secret store. Never commit credentials.

- HF_ONLINE_PROVIDER_BASE_URL: HTTPS base URL including API prefix such as /v1.
- HF_ONLINE_PROVIDER_MODEL: exact model ID pinned by the gateway.
- HF_ONLINE_PROVIDER_API_KEY: provider credential; override its variable name with HF_ONLINE_PROVIDER_KEY_ENV.
- HF_ONLINE_GATEWAY_TOKEN: separate local bearer token required by callers.
- HF_ONLINE_ENABLE_BILLABLE_REQUESTS: must explicitly equal true before a provider call is possible.
- HF_ONLINE_MAX_REQUESTS: per-process hard cap, default 1.
- HF_ONLINE_MAX_CONCURRENT: in-flight cap, default 1.
- HF_ONLINE_PORT: loopback port, default 11830.

Binds only to 127.0.0.1; requires HTTPS upstream; blocks redirects; pins one model; caps request body at 256 KiB and output at 512 tokens. Receipts contain request ID, model/provider, duration, token usage, outcome and response SHA-256 only. Prompts, completions and credentials are not written to receipts. Receipt write failures are counted in /health.

## Connect the existing LocalOrchestrator

Set the following in the orchestrator process environment. The gateway token must exactly match HF_ONLINE_GATEWAY_TOKEN; the model must exactly match HF_ONLINE_PROVIDER_MODEL.

- HF_ORCHESTRATOR_PROVIDER=heavenzfire-api
- HF_GATEWAY_URL=http://127.0.0.1:11830
- HF_GATEWAY_TRANSPORT=loopback
- HF_GATEWAY_PROVIDER=openai
- HF_GATEWAY_MODEL=<the configured hosted model ID>
- HF_GATEWAY_TOKEN=<the same local gateway bearer token>

The orchestrator uses its existing OpenAI-compatible gateway client. Confirm strict-local-only policy is not enabled before choosing this explicitly remote route.

## Run and verify

Run from repository root: node .\UnifiedField\OnlineInference\server.cjs
Health: GET http://127.0.0.1:11830/health
Models: authenticated GET /v1/models
Inference: authenticated POST /v1/chat/completions

Tests: node --test .\UnifiedField\OnlineInference\server.test.cjs
Tests use a synthetic in-process provider and do not contact a hosted provider or incur usage charges.