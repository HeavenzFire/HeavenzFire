# HeavenzFire Blender World (branch-only)

## Safety state
- Target scene: existing Blender PID 10424, Rosey packed.blend.
- Never launch a second Blender process for this task; never kill/restart the open session.
- The world script is prepared only. It has NOT been sent to Blender because free RAM was measured below 1 GB and the bridge socket was unavailable.
- The script does not import the 238 MB RealisticFemale FBX, save the .blend, or modify Rosey's rig/actions.

## Serialize all six agents
All three Muse and three GPT instances must use the same Windows named mutex before sending scene commands or writing shared Blender artifacts:

```powershell
python tools/blender-world/blender_job_client.py tools/blender-world/build_mountain_world.py
```

Mutex: `Local\HeavenzFire.Blender.Scene.10424`. Windows releases it if a client process exits or crashes. Do not bypass the sender for concurrent scene writes. `activeRuns=0` in the orchestrator is not a Blender scene lock.

## Prepared world
The idempotent builder creates a single 41x41 terrain mesh, four distant low-poly peaks, 18 fir trees, 22 rocks, a Nishita sky and a sun in `HF_WORLD_MOUNTAIN_TOP`. It uses no subdivision/displacement modifiers and only deletes/replaces its own generated collection. Rosey and existing scene objects are left intact.

## Run gate
Before execution, verify PID 10424 is still the open Blender session, the user has saved a recoverable copy of the .blend, at least 2 GB free RAM is available, and TCP 127.0.0.1:9876 is listening. Execute one job at a time. The bridge's current handler has no request-size framing/queue limits and must not be fed concurrent clients directly.