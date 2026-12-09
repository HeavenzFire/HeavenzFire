# Selene — Living World

Selene is a browser-rendered WebGL world with a first-person avatar, procedural island landscape, local journey memory, and an optional connection to the HeavenzFire Cognitive Runtime.

## Launch

Start the local Digital Brain server from this directory:

```powershell
node .\HeavenzFire-DigitalBrain-Server.cjs
```

Then open:

`http://127.0.0.1:8797/selene`

The server binds to loopback. The page is served by the same origin as its local API.

## World and environment

- First-person WebGL environment with a procedural rolling-terrain island.
- Generated 3D grass blades, tree trunks, and clustered leafy canopies.
- A surrounding ocean plane and distant mountain range with snow caps.
- A gradient sky dome with a moving sun, moving moon, and stars.
- Eight drifting cloud formations.
- Accelerated day/night cycle: one complete cycle takes six minutes.
- Existing landmarks: The First Tree, The Memory Stone, The Quiet Pool, and The Observatory.

The landscape, vegetation, sky objects, and clouds are generated geometry rendered locally by WebGL. They are not video backgrounds or downloaded images. Terrain height, grass placement, tree placement, and mountain placement are procedural. The ocean surface is currently a static geometric plane; animated waves and water reflections are not yet implemented.

## Controls and journey memory

- WASD or arrow keys move through the First Meadow.
- Drag the mouse to look around.
- Click the ground to walk toward a point.
- Approach landmarks to record an encounter.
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

World coordinates and all terrain/weather-like visuals are simulated. The cognitive runtime provides a local text-response interface with bounded memory and a computational graph, not evidence of consciousness or independent agency. The Avatar Body and physical actuation are not controlled by this interface.

## Verification

Run:

```powershell
node --check .\HeavenzFire-DigitalBrain-Server.cjs
node --test .\Selene-Living-World.test.cjs
```

The contract suite checks the world renderer features and local cognitive integration. Browser QA should additionally verify WebGL shader compilation, a live rendering frame, and console errors on the target GPU/browser.
