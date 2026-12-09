# HeavenzFire Browser Platform

HeavenzFire-owned browser automation for local Windows agents and self-hosted online workers. This service is not a hosted browser-agent vendor and has no per-action credit meter. You own the runtime and infrastructure; online hosting still has ordinary compute and bandwidth costs.

## What is included

- One HTTP control API for local and online browser workers.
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

Local mode binds to loopback only. It does not require a cloud account or bearer token. Create an isolated session:

```powershell
$body = @{ allowedOrigins = @('https://example.com'); startUrl = 'https://example.com' } | ConvertTo-Json
$s = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:18889/v1/sessions' -ContentType 'application/json' -Body $body
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:18889/v1/sessions/$($s.session.id)/actions" -ContentType 'application/json' -Body '{"type":"snapshot"}'
```

## Self-hosted online mode

Run the same service on a machine/container you control. Supply a cryptographically random bearer secret of at least 32 characters, bind to a non-loopback interface, and put a TLS reverse proxy in front of it. Do not expose the raw HTTP service directly to the public internet.

```bash
export HF_BROWSER_MODE=online
export HF_BROWSER_HOST=0.0.0.0
export HF_BROWSER_PORT=18889
export HF_BROWSER_TOKEN="$(openssl rand -hex 32)"
docker build -t heavenzfire-browser:local UnifiedField/BrowserPlatform
docker run --rm -p 127.0.0.1:18889:18889 \
  -e HF_BROWSER_MODE=online -e HF_BROWSER_HOST=0.0.0.0 \
  -e HF_BROWSER_TOKEN="$HF_BROWSER_TOKEN" heavenzfire-browser:local
```

For a repeatable server deployment, use the Compose file:

```bash
cp .env.example .env
# Replace HF_BROWSER_TOKEN in .env with: openssl rand -hex 32
docker compose up -d --build
```

Compose publishes the worker only on host loopback (`127.0.0.1:18889)); terminate TLS at a reverse proxy on that host or connect through a private overlay network. Never commit the real `.env` file.

The example publishes only to the host loopback interface. Configure a TLS reverse proxy or private overlay network to reach it remotely. For internet-facing deployment, add rate limiting, per-agent identities, secret rotation, monitoring, and a durable session store before production use.

Online mode rejects localhost and blocks DNS resolutions to private/reserved IP ranges. The session origin allowlist is mandatory in both modes. DNS is checked before navigation and each routed browser request. Local mode can access explicitly allowlisted local development services; online mode cannot.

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

The existing HeavenzFire workstation MCP bridge now exposes browser tools for creating/listing/closing sessions, navigation, click, fill, keypress, scroll, history, reload, page snapshots, and screenshots. On Windows, the MCP bridge starts the local browser service automatically on the first browser-tool call after the Playwright runtime is installed. Screenshots are returned as MCP image content so a visual agent can inspect the page.

Online agents can call the same REST API through the authenticated self-hosted endpoint. A remote MCP gateway can be layered over that API without changing the browser engine or action contract. Do not give browser sessions unrestricted shell or filesystem access.

## License and dependencies

HeavenzFire integration code: MIT. Playwright is an independent open-source dependency; see its upstream license and browser distribution terms. Chromium is installed from the official Playwright browser image for online workers.
