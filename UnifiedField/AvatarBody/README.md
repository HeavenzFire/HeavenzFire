# HeavenzFire Avatar Body — loopback emulation

The Avatar Body is a bounded, loopback-first virtual body service. It retains the separate seven-channel Azazel Sensory Engine and exposes explicit sensor-permission state. It does not claim physical actuation or hardware discovery.

## Launch

From the repository root with Node.js 20+:

```powershell
node .\UnifiedField\AvatarBody\avatar-body-server.cjs
```

The default endpoint is `http://127.0.0.1:8799`. Override the port with `HEAVENZFIRE_AVATAR_BODY_PORT`.

## Body API

- `GET /health` — service mode and physical-actuation status.
- `GET /api/state` — body pose, bounded observations, and sensory-engine state.
- `GET /api/events?after=0` and `GET /api/observations?limit=20` — bounded history.
- `POST /api/perception` — structured body observation.
- `POST /api/move` — movement is emulated only and requires `userConfirmed: true`; voice-originated movement also requires `transcriptReviewed: true`.
- `POST /api/hardware-status` — records caller-supplied status; does not discover devices.

## Sensory Engine API

- `GET /api/sensory/state`, `/api/sensory/events`, `/api/sensory/observations` — state and bounded records.
- `POST /api/sensory/observe` — normalized observation ingestion.
- `POST /api/sensory/fuse` — freshness-gated cross-modal summary.
- `POST /api/sensory/channel-status` — explicit availability transition.
- `POST /api/sensory/permission` — camera/microphone permission transition.

Raw audio/video payloads are not stored or transmitted by the sensory core. The service does not infer that a sensor is physically connected.

## Safety and transport

The server binds only to `127.0.0.1`. It validates the Host header, allowlists exact local Origins, and responds to bounded CORS preflight requests. Remote access requires an independently secured tailnet-only proxy and ACLs; this service does not provide authentication.

Every movement request passes through the companion runtime gate. Dashboard movement requires explicit confirmation. Voice-originated movement additionally requires transcript review. Physical-actuation requests are denied. The server does not implement a five-second confirmation lease.

Movement steps are capped at 0.25 units; turns are capped at 30 degrees per request; coordinates stay within fixed world bounds. Event and observation histories are bounded. `physicalActuationEnabled` remains false.

## Tests

```powershell
node --test .\UnifiedField\AvatarBody\avatar-body.test.cjs
node --test .\UnifiedField\AvatarBody\avatar-body-server.security.test.cjs
node --test .\UnifiedField\SensoryEngine\sensory-engine.test.cjs
```

Passing software tests do not establish live sensor availability, voice consent, camera/microphone operation, or physical actuator connectivity.
