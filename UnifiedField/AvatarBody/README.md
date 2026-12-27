# HeavenzFire Avatar Body — multi-agent emulation

Loopback-first body subsystem for the Unified Field. Each canonical role has a stable identity and replaceable avatar, voice, and body references. Each role receives isolated bounded pose and observation state. The Azazel Sensory Engine remains available as a separate seven-channel emulation subsystem.

## Start (Windows PowerShell 5.1)

Run `node .\UnifiedField\AvatarBody\avatar-body-server.cjs` from the repository root. Default health endpoint: `http://127.0.0.1:8799/health`.

If 8799 is occupied, set `$env:HEAVENZFIRE_AVATAR_BODY_PORT = '18879'` before launch.

## Agent identity and API

- `GET /health` — service mode, agent count, registry schema, and physical-actuation flag.
- `GET /api/agents` — canonical identities and avatar/voice/body references.
- `GET /api/agents/:agentId/embodiment` — one role's identity and embodiment references.
- Existing body routes accept optional `agentId` in a GET query or POST JSON body; omitted IDs retain backward-compatible routing to `architect`.
- `GET /api/state?agentId=architect` — selected body state plus the shared sensory-engine state.
- `GET /api/events?agentId=architect&after=0` — selected body's bounded event history.
- `GET /api/observations?agentId=architect&limit=20` — selected body's bounded observation history.
- `POST /api/perception` — body perception ingestion.
- `POST /api/move` — bounded emulated movement; dashboard requests require explicit `userConfirmed: true`, and voice-originated requests additionally require `transcriptReviewed: true`.
- `POST /api/hardware-status` — records explicitly supplied hardware status metadata.

## Sensory engine API

The W4-4 Azazel Sensory Engine remains mounted into the same service:

- `GET /api/sensory/state` — seven-channel state, privacy flags, and permission status.
- `GET /api/sensory/events?after=0` — `heavenzfire.event.v1` sensory events.
- `GET /api/sensory/observations?limit=20` — bounded normalized sensory observations.
- `POST /api/sensory/observe` — ingest one normalized observation.
- `POST /api/sensory/fuse` — timestamp/freshness-gated cross-modal summary.
- `POST /api/sensory/channel-status` — update a channel's honest availability status.
- `POST /api/sensory/permission` — record an explicit camera/microphone permission transition.

See `UnifiedField/SensoryEngine/README.md` for observation contracts, browser adapter consent boundaries, sampling targets, tests, and limitations.

## Persistence and safety boundaries

- The identity registry is seeded from `UnifiedField/LocalOrchestrator/agent-manifest.json` and stored outside the Git checkout. Set `HEAVENZFIRE_AGENT_EMBODIMENTS` to select a private path. Otherwise, the server uses `%LOCALAPPDATA%\HeavenzFire\state`, `$XDG_STATE_HOME/heavenzfire`, or `~/.local/state/heavenzfire`.
- Registry writes use a bounded schema, reject symlinks/non-regular files, write a private temporary file, fsync, and atomically rename. Credential, API-key, consent-artifact, and private-media fields are not accepted.
- Per-agent pose, event history, and body observations are in memory and reset when the service restarts. The persistent registry stores identity references, not live body state.
- The sensory core is in-memory and bounded. Its state reports `networkTransmission: none_by_core`; raw audio, video, and biometric payloads are not persisted or transmitted by the core.
- The service defaults to `127.0.0.1`. Container use may bind internally to `0.0.0.0` only with the trusted-proxy-only setting; Compose publishes host port 8799 on `127.0.0.1` only. Do not expose the service directly to the public internet. The API does not provide user authentication; any remote access requires an independently secured, tailnet-only proxy and ACLs.
- Movement is emulated only. No motor driver or physical actuation is enabled. `physicalActuationEnabled` remains false.
- Every movement request passes through the companion runtime gate. Dashboard movement requires explicit confirmation; voice-originated movement additionally requires transcript review. Physical-actuation requests are denied. No five-second confirmation lease is implemented.
- Hardware status is caller-supplied metadata, not device discovery. Never mark a sensor connected without independent verification.
- Motion steps are limited to 0.25 units, turns to 30 degrees per request, and the virtual body stays inside fixed world bounds. Body and sensory payload limits and event histories remain bounded.

## Verification

From the repository root with Node.js 20+:

```powershell
node --test .\UnifiedField\AvatarBody\agent-embodiment-registry.test.cjs
node --test .\UnifiedField\AvatarBody\agent-body-runtime.test.cjs
node --test .\UnifiedField\AvatarBody\agent-body-server.test.cjs
node --test .\UnifiedField\AvatarBody\avatar-body.test.cjs
node --test .\UnifiedField\SensoryEngine\sensory-engine.test.cjs
```

A passing test fixture establishes the tested software contract only. It does not prove a camera, microphone, model process, physical actuator, remote proxy, or always-available host is connected.
## Per-agent cognitive state

The Avatar Body runtime now attaches an isolated 16-node deterministic recurrent state substrate to each canonical agent. Successful movement, perception, and hardware-status events update only that agent's activation state. State snapshots are atomically persisted below the configured HeavenzFire state root at `agent-neural/<agentId>.json`; the read-only loopback route `/api/agents/<agentId>/cognition` exposes the state and its capability descriptor. The descriptor explicitly reports `learnedWeights: false` and `inferenceModel: null`: this is a persistent computational state graph, not a trained neural network or evidence of consciousness. Language-model inference remains a separate Digital Brain gateway operation.

The Digital Brain avatar page also forwards derived, non-image sensory summaries to the Avatar Body loopback proxy at `/api/body/perception` for the `architect` agent. The payload carries `semanticDecision: ABSTAIN`; raw camera frames are not forwarded to the Avatar Body memory or neural-state store. The Digital Brain episodic journal and Avatar Body per-agent recurrent snapshot remain separate persistence layers.
