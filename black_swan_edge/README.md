# Q7 Black Swan Edge Runtime

Standard-library Python edge service for a Zach-owned desktop / IoT hub. This is a bounded local control plane, not a cloud agent or quota-circumvention mechanism.

- **Ports:** existing UnifiedField origin stays at 127.0.0.1:8765; this service defaults to 127.0.0.1:8766 to prevent collision.
- **Egress:** default deny. Ollama and UnifiedField endpoints must be explicit credential-free HTTP URLs using literal loopback IPs. DNS names, HTTPS, LAN and public hosts are rejected.
- **Inference:** Ollama at 127.0.0.1:11434/api/generate. No key/account/provider rotation or quota evasion. Local quota exhaustion returns 429; no retry storm.
- **Scheduling:** bounded queue, priority hub > site > device > sensor; reject on full.
- **Budget:** operator-configured rolling window for tasks and inference; local cap is not a provider quota.
- **Ledger:** local SQLite WAL event log.
- **IoT:** event ingestion only for explicit device allowlist with HMAC-SHA256 signatures. No discovery, scanning, remote shell, or commands to non-owned devices.
- **Watchers:** states derived from queue/quota saturation and observed/configured device IDs; unconfigured layers are never labeled healthy.
- **Auth:** mutations and event reads require Bearer token generated once in data-dir/api.token. Protect the data directory with Windows ACLs.

## Run on Windows

Python 3.10+, no third-party dependencies.

    py -m unittest discover -s tests -v
    py -m black_swan_edge --data-dir "$env:LOCALAPPDATA\HeavenzFire\black-swan" --bind 127.0.0.1 --port 8766

## API

- GET /health
- GET /v1/status
- GET /v1/watchers
- GET /v1/events (Bearer token)
- POST /v1/tasks body {"tier":"hub|site|device|sensor","payload":{...}}
- POST /v1/infer body {"model":"qwen2.5:3b","prompt":"..."}
- POST /v1/iot/events body {"device_id":"...","event":{...},"signature":"<hex HMAC-SHA256>"}

All POST routes require Authorization: Bearer <token>. The runtime does not forward events to UnifiedField because its event/task contract has not yet been confirmed. A real ZDH deployment, live Ollama request, and physical IoT device integration must be verified on the owner's desktop; unit tests are not production proof.
