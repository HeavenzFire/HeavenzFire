# HeavenzFire living-avatar enhancements

All modules are local-only and opt-in. Nothing here is auto-run against the live Blender scene.

## Vision grounding
- `vision_adapter.py` queries Ollama `/api/show` and requires the explicit `vision` capability before sending image bytes.
- Current installed `gemma3:1b` reports only `completion`; current small Qwen model is text-only. The adapter must abstain until an already-installed vision-capable model is confirmed.
- No model downloads, model loads, or external calls are performed.

## Persistent memory
- `avatar_memory.py` stores bounded per-persona SQLite records under `%LOCALAPPDATA%\HeavenzFire\Avatars\minds.sqlite3`.
- Create separate stores: `AvatarMemory("sophia")` and `AvatarMemory("ada")`.
- At startup, append `"\n".join(memory.recall(8))` to each persona's prompt context.
- After each completed turn, call `memory.remember_exchange(incoming_text, reply_text)`.
- SQLite WAL, 500 records per persona by default, no embeddings or background worker.

## Motion and bedroom
- `idle_motion.py` is a Blender-console script: low-amplitude breathing and head sway; blink only if an existing blink/eye-close shape key is found. It does not create keyframes or touch the jaw.
- `bedroom_finish.py` is a Blender-console script: reversible bevel modifiers, two simple curtain meshes, and two soft area lights. It owns only `HF_BEDROOM_FINISH` objects and does not save the .blend.
- Before either script is run, save a recoverable copy of the scene. Do not run while free RAM is below 1.5 GB.

## Ada hair
The scan found Rosey hair texture maps, but no separately named Ada hair mesh/FBX/OBJ/GLB. Do not attach Rosey's hair to Ada based on texture names alone. First inspect the existing GLB/Blender asset object names and topology when memory allows.

## Watchdog
The branch watchdog extension tracks `avatar_talk.py` and `avatar_duo.py` as protected processes. It never stops either process. It only starts a missing mind when Blender, bridge, and Ollama are healthy and free RAM is at least 1.5 GB. If a mind is alive, Ollama is protected from the RAM guard so its inference backend is not removed underneath it.

The currently running watchdog process has already loaded its old script into memory. The branch change is for the next controlled watchdog start; do not restart it while RAM is critical.
