# GPT Master Local Gateway

This is the authenticated port-11800 facade used by the GPT Master extension. It proxies only to the existing local Inference Fabric at `127.0.0.1:11820`.

## Security behavior

- Requires `HF_GPT_MASTER_TOKEN` with at least 32 bytes; startup fails without it.
- Binds only to `127.0.0.1`.
- Accepts only loopback clients and the expected Host header.
- If `HF_GPT_MASTER_EXTENSION_ORIGIN` is configured, requests with an Origin must match it exactly.
- Uses constant-time token comparison.
- Authenticates health, model discovery, provider discovery, and inference routes.
- Rejects redirects, oversized bodies/responses, non-loopback upstreams, and malformed chat payloads.
- Routes to the selected model through the local fabric; no provider fallback.
- Does not log prompts, responses, or credentials.

CORS is not authentication. The bearer token and loopback/Origin checks are the security controls.

## Configure on Windows PowerShell

Generate a token locally; do not paste it into GitHub, ChatGPT, logs, or screenshots:

```powershell
$bytes = New-Object byte[] 48
[System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
$env:HF_GPT_MASTER_TOKEN = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
$env:HF_GPT_MASTER_EXTENSION_ORIGIN = 'chrome-extension://<extension-id>'
```

The token exists only in the current PowerShell process environment. A persistent deployment should move it to Windows DPAPI-backed storage and load it into the gateway process without writing plaintext to disk.

## Start

Start the existing Inference Fabric first, then run:

```powershell
node .\products\gpt-master\gateway\server.cjs
```

The gateway fails closed if the token or exact extension origin is absent, or if the fabric URL is not exactly `http://127.0.0.1:11820`. The existing legacy `UnifiedField/QuantumLab/heavenzfire-ai-gateway.cjs` also defaults to port 11800; inspect and stop that process manually before starting this gateway. Do not start both on the same port. The guarded helper `products/gpt-master/Start-GptMaster.ps1` checks the fabric and refuses an occupied port; it does not terminate another process.

To route the existing local orchestrator through GPT Master instead of direct model backends, set these in the same local PowerShell session before launching the orchestrator:

```powershell
$env:HF_ORCHESTRATOR_PROVIDER = 'heavenzfire-api'
$env:HF_GATEWAY_URL = 'http://127.0.0.1:11800'
$env:HF_GATEWAY_API_KEY = $env:HF_GPT_MASTER_TOKEN
$env:HF_GATEWAY_PROVIDER = 'local-fabric'
$env:HF_GATEWAY_MODEL = 'heavenzfire-unified'
```

The orchestrator's default provider remains unchanged for legacy compatibility; GPT Master must be selected explicitly.

## Verify

```powershell
node --test .\products\gpt-master\gateway\server.test.cjs
```

The extension requires the authenticated health response and refuses the legacy gateway. This module has not yet been run on the target Windows host; test commands are specified, not claimed as executed.
