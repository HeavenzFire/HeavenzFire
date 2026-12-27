# HeavenzFire Reliability Monitor MVP
Node.js 20+, no third-party runtime dependencies. Local-first HTTPS availability, latency and TLS expiry monitor.

## Start (PowerShell)
```powershell
$env:HF_MONITOR_API_KEYS = 'pilot:replace-with-a-long-random-secret-value'
$env:HF_MONITOR_HOST = '127.0.0.1'
$env:HF_MONITOR_PORT = '18795'
node .\server.cjs
```
Credentials are comma-separated tenant-id:secret pairs; tenant IDs allow letters, digits, underscore and hyphen; secrets need 24+ characters. State persists beneath state/tenants/<tenant-id>; HF_MONITOR_STATE_DIR changes the root.

## API
Except GET /health, send Authorization: Bearer <tenant-secret>.
- POST /v1/targets JSON {"name":"Homepage","url":"https://example.com/health","intervalSeconds":300}
- GET /v1/targets
- POST /v1/checks/run JSON {"targetId":"..."}
- GET /v1/checks?targetId=...&limit=100
Scheduled intervals are 60-3600 seconds; max 50 targets and 120 API requests per tenant per minute.

## Safety boundaries
HTTPS on port 443 only; blocks URL credentials, fragments, IP literals and localhost. DNS must resolve to public IPv4 and selected address is pinned for TLS. Redirects are limited to three and revalidated. Requests time out after 10 seconds; only a one-byte range is requested and response bodies are not stored. Tenant ownership is checked on every data operation.

## Limitations
Single process; rate limits are process-local. No customer portal, billing, alert delivery, managed secrets, multi-instance locking, automated backups or reverse proxy. Scheduler stops with process. IPv6-only hosts unsupported. Tests use a deterministic probe adapter; they do not verify external network/TLS behavior. Do not expose publicly before security review, TLS termination, backups, process supervision, alerting and load testing.

The scheduler dispatches at most five probes concurrently. Manual checks reset the target next-check time. SIGINT/SIGTERM stop the scheduler and close the HTTP listener cleanly.
