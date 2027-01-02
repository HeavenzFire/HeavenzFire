# HeavenzFire Browser Platform

HeavenzFire-owned browser automation for local Windows agents and self-hosted online workers. This service is not a hosted browser-agent vendor and has no per-action credit meter. You own the runtime and infrastructure; online hosting still has ordinary compute and bandwidth costs.

## What is included

- One HTTP control API for local and online browser workers.
- A standard stateless Streamable HTTP MCP endpoint at `/mcp` for MCP-compatible clients.
- Isolated Playwright browser contexts per session.
- Session-scoped exact-origin allowlists applied to every browser request.
- Navigation, click, fill, press, scroll, back, forward, reload, page snapshot, and screenshot actions.
- Bearer authentication for online deployments, request-size limits, bounded session count, action timeouts, session TTL cleanup, and health endpoint.
- Docker image for a self-hosted online worker.

## Local Windows mode

Requirements: Node.js 20.18+.

```powershell
cd UnifiedField/BrowserPlatform
npm install
npx playwright install chromium
$env:HF_BROWSER_MODE = 'local'
$env:HF_BROWSER_HOST = '127.0.0.1'
$env:HF_BROWSER_PORT = '18889'
npm test
npm start
```

Local mode binds to loopback only. It does not require a cloud account or bearer token. It also validates the loopback Host and Origin and rejects non-JSON POSTs, preventing ordinary cross-origin browser pages from using the local control API. Create an isolated session:

```powershell
$body = @{ allowedOrigins = @('https://example.com'); startUrl = 'https://example.com' } | ConvertTo-Json
$s = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:18889/v1/sessions' -ContentType 'application/json' -Body $body
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:18889/v1/sessions/$($s.session.id)/actions" -ContentType 'application/json' -Body '{"type":"snapshot"}'
```

## Self-hosted online mode

Run the same browser service on a Linux machine or server you control only when you intentionally choose an online deployment. This configuration publishes a public HTTPS reverse proxy; it is not started by the Windows local launcher. The online deployment uses a high-entropy bearer token, a private Docker network between the browser and reverse proxy, and Caddy for automatic HTTPS. The raw browser-control port is never published directly.

Requirements:
- A Linux server with Docker Engine and the Compose plugin.
- A DNS name whose A/AAAA record points to that server.
- Inbound TCP ports 80 and 443 available for Caddy's ACME certificate flow.

From `UnifiedField/BrowserPlatform` on the server:

```bash
cp .env.example .env
# Edit .env: set BROWSER_DOMAIN, ACME_EMAIL, and HF_BROWSER_TOKEN.
# Generate the token with: openssl rand -hex 32
docker compose up -d --build
```

Caddy obtains and renews HTTPS certificates automatically. The public endpoint is `https://<BROWSER_DOMAIN>`; send `Authorization: Bearer <HF_BROWSER_TOKEN>` with every API request except `GET /health`. The browser container is reachable only on the internal Compose network. Never commit the real `.env` file.

For a manual deployment behind an existing TLS reverse proxy, run the container with `HF_BROWSER_MODE=online`, `HF_BROWSER_HOST=0.0.0.0`, and a unique `HF_BROWSER_TOKEN` of at least 32 characters. Publish the service only to the reverse proxy's private interface, not directly to the public internet.

Online mode rejects localhost and blocks DNS resolutions to private/reserved IP ranges. The session origin allowlist is mandatory in both modes. DNS is checked before navigation and each routed browser request; this is a defense-in-depth check, not a substitute for network-layer egress policy or a guarantee against every DNS-rebinding race. Keep the worker in an isolated container/network with outbound egress restrictions as an additional SSRF defense. Local mode can access explicitly allowlisted local development services; online mode cannot. For production multi-agent use, add per-agent identities, token rotation, rate limiting, monitoring, and a durable session store.

## API

All routes except `GET /health` require `Authorization: Bearer <HF_BROWSER_TOKEN>` when a token is configured.

- `GET /health`
- `GET /v1/tools`
- `GET /v1/sessions`
- `POST /v1/sessions` body: `{ "allowedOrigins": ["https://example.com"], "startUrl": "https://example.com" }`
- `POST /v1/sessions/:id/actions` body uses one of:
  - `{"type":"navigate","url":"https://example.com/path"}`
  - `{"type":"click","selector":"button.submit"}`
  - `{"type":"fill","selector":"input[name=q]","value":"search terms"}`
  - `{"type":"press","selector":"input[name=q]","key":"Enter"}`
  - `{"type":"scroll","deltaY":600}`
  - `{"type":"back"}`, `{"type":"forward"}`, `{"type":"reload"}`
  - `{"type":"snapshot"}`, `{"type":"screenshot"}`
- `DELETE /v1/sessions/:id`

The screenshot response contains JPEG base64 data. Session contexts are ephemeral and isolated; browser storage is not persisted after the service restarts. The first release deliberately does not import personal Chrome/Edge cookies, bypass CAPTCHAs, or store passwords.

## Agent integration

The HTTP API is the shared browser-control contract. Local and online agents call the same endpoints.

The existing Chrome MV3 extension and stdio MCP server remain available in `UnifiedField/BrowserBridgeMV3`; Browser Platform does not replace or remove that path. The extension still requires owner pairing and loading into Chrome, while Browser Platform runs as a separate local Chromium service.

The Browser Platform exposes its own REST API and Streamable HTTP MCP endpoint. This is a separate service from the HeavenzFire workstation MCP bridge: the workstation bridge does not proxy browser tools. The Windows system watchdog can start this local service when Node.js 20.18+, the Playwright package, and its Chromium executable are already installed and memory allows; it never installs or downloads dependencies. Connect directly to http://127.0.0.1:18889/mcp from a compatible local MCP client. Online agents can use the same REST or MCP API through the authenticated self-hosted endpoint. Do not give browser sessions unrestricted shell or filesystem access.

## Connect from MCP-compatible clients

The browser worker also exposes a standard Streamable HTTP MCP endpoint at `/mcp`. This is the portable connection for MCP-compatible clients; it does not require the HeavenzFire desktop stdio adapter.

- Endpoint: `https://<BROWSER_DOMAIN>/mcp` for an online deployment.
- Transport: Streamable HTTP (JSON-RPC 2.0), stateless.
- Authentication: `Authorization: Bearer <HF_BROWSER_TOKEN>` in online mode.
- Discovery: `tools/list` returns the 13 browser tools; `tools/call` executes them.
- Screenshots are returned as MCP image content.
- Local Windows endpoint: `http://127.0.0.1:18889/mcp`; it is loopback-only and intended for clients running on that same machine.

Configure a client that supports remote Streamable HTTP MCP with the endpoint and bearer token. For example, in a client configuration that accepts an HTTP MCP server, use the endpoint URL above and set its bearer-token authentication header. Keep the token in the client's secret store or environment, never in a shared repository or prompt.

This endpoint is compatible with standard MCP clients and agent runtimes that support Streamable HTTP. ChatGPT web custom-MCP availability and private-tunnel selection remain subject to the target ChatGPT account/workspace features and permissions; a public HTTPS endpoint can be used where remote MCP connections are enabled. OpenAI Secure MCP Tunnel is an optional private-network path for supported OpenAI products, not a requirement for other MCP clients.

The existing stdio adapter remains available for desktop clients that prefer launching a local process. The REST API remains available for agents that use HTTP directly. All three connection methods call the same browser engine and session security checks.

## License and dependencies

HeavenzFire integration code: MIT. Playwright is an independent open-source dependency; see its upstream license and browser distribution terms. Chromium is installed from the official Playwright browser image for online workers.
