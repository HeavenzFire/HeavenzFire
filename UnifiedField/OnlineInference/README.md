# HeavenzFire Online Inference Gateway

Hosted inference runs at the provider; this PC only routes requests. No model weights are loaded locally.

## Gemini setup

1. From this folder, run .\Configure-Gemini-OnlineInference.ps1. Paste the Gemini API key into the hidden prompt. The script stores the key and a generated local gateway token using Windows DPAPI CurrentUser; ACLs are restricted to the current user and SYSTEM.
2. Run .\Start-Gemini-OnlineInference.ps1 in a dedicated PowerShell window. It binds only to 127.0.0.1:11830. Billable generation stays disabled by default.
3. In a second PowerShell window, run .\Test-Gemini-OnlineInference.ps1. This calls the provider's /models catalog through the gateway and confirms the exact configured model ID. It does not generate text.
4. Only after explicit billing authorization, stop and restart the gateway with .\Start-Gemini-OnlineInference.ps1 -EnableBillableRequests. This enables the configured one-request process quota. No automatic canary is launched.

Default candidate: gemini-3.1-flash-lite. Candidate only; the provider catalog check must confirm it is listed before inference. Override with -Model during configuration if needed.

## Orchestrator connection

The startup script sets these values in its own process environment for a matching child process:
- HF_ORCHESTRATOR_PROVIDER=heavenzfire-api
- HF_GATEWAY_URL=http://127.0.0.1:11830
- HF_GATEWAY_TRANSPORT=loopback
- HF_GATEWAY_PROVIDER=gemini
- HF_GATEWAY_MODEL=<configured model>
- HF_GATEWAY_API_KEY=<DPAPI-protected local gateway token>

The gateway script itself starts only the inference gateway, not the 16-role orchestrator. The orchestrator also requires its own bearer token and approval-verifier configuration. Do not disable HF_EGRESS_STRICT_LOCAL_ONLY silently; if it is true, remote execution is blocked.

## API

- GET /health: readiness and bounded quota status; no secrets returned.
- GET /v1/models: authenticated live provider catalog check; non-generation request.
- POST /v1/chat/completions: authenticated, model-pinned generation.

The gateway requires HTTPS upstream, blocks redirects, limits request bodies to 256 KiB and outputs to 512 tokens, and writes metadata-only receipts. Prompts, completions and credentials are not persisted in receipts.

## Tests

Run node --test .\UnifiedField\OnlineInference\server.test.cjs

Tests use synthetic in-process provider responses. They do not contact Google or incur usage charges.