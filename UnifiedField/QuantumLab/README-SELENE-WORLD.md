# Selene — Living World

Selene is a browser-rendered, first-person 3D environment with local journey memory and an optional connection to the HeavenzFire Cognitive Runtime.

## Launch

Start the local Digital Brain server from this directory:

```powershell
node .\HeavenzFire-DigitalBrain-Server.cjs
```

Then open:

`http://127.0.0.1:8797/selene`

The server binds to loopback. The page is served by the same origin as its local API.

## World interaction

- WASD or arrow keys move through the First Meadow.
- Drag the mouse to look around.
- Click the ground to walk toward a point.
- Approach The First Tree, The Memory Stone, The Quiet Pool, and The Observatory.
- Use **Remember this place** or press **R** to add a local journey-memory entry.
- Browser-local memories are bounded to 50 entries and can be cleared in the interface.

## Cognitive runtime connection

The **Connect local brain** button is explicit opt-in. Until it is selected, the world runs as a browser-only simulation and makes no runtime requests.

After connection:
- Selene checks `GET /api/health` and `GET /api/state`.
- The current place and simulated player coordinates are submitted to `POST /api/sense`.
- Landmark changes publish updated world observations while connected.
- Messages entered by the user are sent to `POST /api/chat`.
- The local runtime records conversation turns and uses its configured local inference provider.

The browser only accepts the exact loopback origin `http://127.0.0.1:8797` or `http://localhost:8797`. There are no remote model calls, arbitrary command execution, file access, camera capture, microphone capture, or hardware actuation in this Selene integration.

## Implementation boundaries

The 3D world is a WebGL scene and the player/avatar is rendered in software. World coordinates are simulated values, not physical measurements. The local cognitive runtime provides a text-response interface with bounded memory and a computational graph; this is not evidence of consciousness or independent agency. The Avatar Body and physical actuation are not controlled by this interface.

## Verification

Run:

```powershell
node --check .\HeavenzFire-DigitalBrain-Server.cjs
node --test .\Selene-Living-World.test.cjs
```

The test suite checks source contracts. The local smoke checks also verify that `/selene` returns the 3D page and that the existing `/api/sense` and `/api/chat` endpoints accept local requests. A successful API smoke test does not replace interactive browser QA.

[executed on device: ZDH (a567d953-9237-4af2-8bbd-99f530916ce3)]