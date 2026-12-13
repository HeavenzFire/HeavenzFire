# HeavenzFire Avatar Body — first implementation

Executable multi-agent body subsystem for the Unified Field: persistent per-agent identity, isolated bounded 3D pose, structured perception ingestion, timestamped observation history, event streams, and loopback HTTP API.

## Start (Windows PowerShell 5.1)

Run `node .\UnifiedField\AvatarBody\avatar-body-server.cjs` from the repository root. Default health endpoint: `http://127.0.0.1:8799/health`.

If 8799 is occupied, set `$env:HEAVENZFIRE_AVATAR_BODY_PORT = '18879'` before launch.

## API

- `GET /health` — service identity, agent count, registry schema, and physical-actuation flag.
- `GET /api/agents` — canonical agent identities and embodiment references.
- `GET /api/agents/:agentId/embodiment` — one agent's avatar, voice, and body references.
- Existing body routes accept an optional `agentId` query parameter (GET) or JSON field (POST). Omitted IDs retain backward-compatible routing to the `architect` role.
- `GET /api/state?agentId=architect` — that agent's pose, sensor status, motion sequence, and safety bounds.
- `GET /api/events?agentId=architect&after=0` — that agent's bounded event history after a sequence cursor.
- `GET /api/observations?agentId=architect&limit=20` — that agent's latest structured observations.
- `POST /api/perception` — accepts `{ "agentId": "architect", "sensorId": "camera.front", "type": "visual", "data": { ... } }`.
- `POST /api/move` — bounded virtual movement, e.g. `{ "agentId": "architect", "delta": { "x": 0.1, "y": 0, "z": -0.1 }, "turn": { "yaw": 5 } }`.
- `POST /api/hardware-status` — record explicitly supplied hardware status.

## Safety and honest status

- Loopback-only listener; Node.js built-ins only, no cloud provider, external API, paid token, or added package.
- The registry is seeded from the canonical 16-role orchestrator manifest and stored outside the Git checkout. Override its path with `HEAVENZFIRE_AGENT_EMBODIMENTS`; otherwise the server uses the platform's local application-state directory.
- Movement is simulated only and each agent receives an independent in-memory body state. No motor driver or physical actuation is implemented. Existing Digital Brain proxy routes remain available.
- Hardware status is caller-supplied metadata, not device discovery. Never mark a sensor connected without independent verification.
- Motion steps are limited to 0.25 units, turns to 30 degrees per request, and the virtual body stays inside fixed world bounds.
- Observation payloads are limited to 8 KiB; event history is bounded.

## Verification

Run `node --test .\UnifiedField\AvatarBody\avatar-body.test.cjs` with Node.js 18+ from the repository root.

Next integration steps: connect orchestrator dispatch events to the selected agent's body identity, bind approved voice/avatar assets, and add a reviewed real-camera adapter. Physical actuation remains disabled until device-specific interlocks and stop behavior are implemented and tested. Physical actuation remains disabled until device-specific interlocks and stop behavior are implemented and tested.
