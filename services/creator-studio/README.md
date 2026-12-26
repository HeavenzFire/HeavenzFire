# HeavenzFire Creator Studio

A local-first, zero-telemetry creator-service foundation. Python standard library only; no model weights, paid APIs, external provider, or network dependency is bundled.

## What works now

- Durable SQLite job submission, status, execution, and artifact retrieval.
- Media-type routing for `image`, `video`, `audio`, `code`, and `text`.
- A real local draft-artifact provider for creator-supplied text/code: it writes the supplied content to a local artifact without claiming AI synthesis.
- An explicit offline mock provider for integration tests and interface development. Its JSON result is metadata, not playable/renderable media.
- Provider registry with deterministic duplicate, unsupported-media, and missing-provider errors.
- HTTP API and CLI bound to loopback by default.
- Telemetry is structurally disabled; external providers are disabled by default and are not registered or contacted.

## Run locally

Requires Python 3.11+; no third-party Python packages.

```sh
cd services/creator-studio
python -m unittest discover -s tests -v
python -m creator_studio.cli --data-dir ./creator-data serve
```

In another terminal:

```sh
python -m creator_studio.cli --data-dir ./creator-data submit --media-type code --prompt 'print("hello creator")'
python -m creator_studio.cli --data-dir ./creator-data status
```

The API listens only on `127.0.0.1:8765` by default. API routes:
- `POST /v1/jobs` — JSON: `{"media_type":"text","prompt":"...","provider_id":"local-draft"}`
- `GET /v1/jobs/{job_id}` — durable job status and artifact metadata
- `POST /v1/jobs/{job_id}/run` — execute using the selected registered local provider
- `GET /v1/artifacts/{job_id}` — retrieve artifact bytes

The server deliberately has no CORS support, no remote bind option, and no remote URL fetch. Keep the data directory private to the local OS account.

## Docker

```sh
docker build -t heavenzfire-creator-studio .
docker run --rm -p 127.0.0.1:8765:8765 -v creator-data:/data heavenzfire-creator-studio
```

The container publishes only to host loopback. No outbound network is needed at runtime.

## Capability honesty

| Capability | Current state |
|---|---|
| Image generation | Routing and provider contract only; no image model in this service |
| Video generation | Routing and provider contract only; no video model in this service |
| Audio generation | Routing and provider contract only; no audio model in this service |
| Text/code | Local creator-authored draft artifact materialization; not AI generation |
| Offline mock | Test/development metadata response; not real media |
| Job lifecycle/storage/API | Implemented locally with SQLite and filesystem artifacts |
| External providers | Disabled; none bundled or contacted |

OASIS remains the repository's existing local image library and durable image-generation job subsystem. This service is a host-facing multi-media orchestration boundary, not a replacement for OASIS. The separate pending OASIS native-media work (PR #424 at the time of this branch) is not imported or assumed to be merged.

## Privacy contract

- No analytics, telemetry, crash reporting, phone-home, external URL access, or remote provider calls.
- No external provider is registered by default.
- The configuration rejects attempts to turn telemetry or external providers on.
- Job database and artifacts are local; prompts and generated content are not sent anywhere.
- Loopback HTTP only; no CORS; request body is bounded.
- Provider adapters must explicitly declare network and retention policy. This first service accepts only `network_policy="none"` and `data_retention="none"`.

This is an application-level boundary, not an OS sandbox. Operators should retain host firewall egress-deny policy and local filesystem permissions.

## License and attribution

This service directory's original code is MIT-licensed; see [LICENSE](LICENSE). The repository root license is intentionally untouched. No third-party source, model weights, trademarks, or UI assets are vendored. See [NOTICE](NOTICE) and [ARCHITECTURE.md](ARCHITECTURE.md).
