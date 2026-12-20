# HeavenzFire Avatar Body — first implementation

Executable body subsystem for the Unified Field: bounded 3D pose, structured perception ingestion, timestamped observation history, event stream, and loopback HTTP API.

## Start (Windows PowerShell 5.1)

Install the pinned local validator dependency with `python -m pip install -r requirements-azazel-body.txt`, then run `node .\\UnifiedField\\AvatarBody\\avatar-body-server.cjs` from the repository root. Default health endpoint: `http://127.0.0.1:8799/health`.

If 8799 is occupied, set `$env:HEAVENZFIRE_AVATAR_BODY_PORT = '18879'` before launch. Set `HEAVENZFIRE_PYTHON` if the Python executable is not named `python` on Windows or `python3` elsewhere.

## API

- `GET /health` — service identity, strict body-state validator status, and physical-actuation flag.
- `GET /api/state` — virtual pose, sensor status, motion sequence, safety bounds.
- `GET /api/body-state` — most recently accepted Azazel body-state metadata, held in memory only.
- `POST /api/body-state` — validate and accept one body-state JSON document against `schemas/azazel/body-state.schema.json`. Enforces strict UTF-8, duplicate-key rejection, non-finite-number rejection, schema rules, semantic interval ordering, and a 64 KiB limit. Invalid documents are rejected before replacing the in-memory latest state.
- `GET /api/events?after=0` — bounded event history after a sequence cursor.
- `GET /api/observations?limit=20` — latest structured observations.
- `POST /api/perception` — accepts `{ "sensorId": "camera.front", "type": "visual", "data": { ... } }`.
- `POST /api/move` — bounded virtual movement, e.g. `{ "delta": { "x": 0.1, "y": 0, "z": -0.1 }, "turn": { "yaw": 5 } }`.
- `POST /api/hardware-status` — record explicitly supplied hardware status.

## Safety and honest status

- Loopback-only listener; no cloud provider, external API, paid token, telemetry, or automatic upload.
- The strict validator is a local Python subprocess using the pinned `jsonschema` dependency. If Python or the dependency is unavailable, the endpoint fails closed with HTTP 503.
- Body-state metadata is held in memory only; it is not written to disk by this service.
- Movement is simulated only. No camera capture, microphone capture, motor driver, physical actuation, or automatic Digital Brain connection is implemented in this first slice.
- Hardware status is caller-supplied metadata, not device discovery. Never mark a sensor connected without independent verification.
- Motion steps are limited to 0.25 units, turns to 30 degrees per request, and the virtual body stays inside fixed world bounds.
- Observation payloads are limited to 8 KiB; event history is bounded.

## Verification

Run `python -m pip install -r requirements-azazel-body.txt`, then `node --test .\\UnifiedField\\AvatarBody\\avatar-body.test.cjs` with Node.js 20+ and Python 3.12 from the repository root.

Physical actuation remains disabled until device-specific interlocks and stop behavior are implemented and independently tested.

## W4-4 sensory integration

The W4-4 Azazel Sensory Engine is mounted into this same service:

- `GET /api/sensory/state` — seven-channel state, privacy flags, and permission status.
- `GET /api/sensory/events?after=0` — sensory events.
- `GET /api/sensory/observations?limit=20` — bounded normalized sensory observations.
- `POST /api/sensory/observe` — ingest one normalized observation.
- `POST /api/sensory/fuse` — timestamp/freshness-gated cross-modal summary.
- `POST /api/sensory/channel-status` — update a channel's availability status.
- `POST /api/sensory/permission` — record a camera/microphone permission transition.

See `UnifiedField/SensoryEngine/README.md` for the observation contract, consent boundaries, tests, and limitations. Raw audio/video capture is not implemented by this service.
