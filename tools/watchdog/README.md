# HeavenzFire Watchdog

- Per-user Windows Scheduled Task; no elevation or Windows service registration required.
- Local-only checks on 18888, 18990, 18797, 9876, 8188, 11434, 8795, and 4173.
- JSONL health log: %LOCALAPPDATA%\HeavenzFire\Watchdog\health.jsonl (rotates at 1 MiB).
- Exponential retry backoff, 15 seconds to 5 minutes.
- Below 0.5 GB RAM, stop only recognized optional listener processes in order: Image App, Human Forge, ComfyUI, Ollama.
- Never terminates Blender, Chrome, MCP, PeerLink, Orchestrator, avatar_talk.py, or avatar_duo.py.
- Ollama is protected from RAM-guard shutdown while either avatar mind is alive.
- Tracks avatar_talk.py and avatar_duo.py; starts a missing mind only when free RAM is at least 1.5 GB and Blender, bridge, and Ollama are healthy.
- Blender relaunches with Rosey packed.blend and bridge script only when no Blender process exists. Never relaunches over a live Blender process.
- Heavyweight starts wait for at least 1.5 GB free RAM.
- PeerLink and Orchestrator restart as a pair only when both are down. Partial states are left untouched.
- No outbound calls or prompt/credential collection.
- Install: powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\watchdog\Install-HeavenzFire-Watchdog.ps1
- Remove: Unregister-ScheduledTask -TaskName HeavenzFire-Watchdog -Confirm:$false

The running watchdog process has the previous script loaded in memory. These avatar-supervision changes take effect only after a future controlled restart of the task. Do not restart it while RAM is critical.
