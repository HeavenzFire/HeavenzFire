# HeavenzFire Watchdog

- Per-user Windows Scheduled Task; no elevation or Windows service registration required.
- Local-only checks on 18888 (MCP), 18889 (Browser Platform), 18990 (PeerLink), 18797 (Local Orchestrator), 18799 (Dots API), 9876 (Blender bridge), 8188 (ComfyUI), 11434 (Ollama), 8795 (Image App), and 4173 (Human Forge).
- JSONL health log: %LOCALAPPDATA%\HeavenzFire\Watchdog\health.jsonl (rotates at 1 MiB).
- Exponential retry backoff, 15 seconds to 5 minutes.
- Below 0.5 GB RAM, enter low-memory mode, defer optional heavyweight starts, and record the condition. The watchdog never terminates an existing process.
- Preserves all existing applications and workers, including Blender, Chrome, MCP, Browser Platform, PeerLink, Orchestrator, Ollama, ComfyUI, Image App, Human Forge, and avatar minds.
- Tracks avatar_talk.py and avatar_duo.py; starts a missing mind only when free RAM is at least 1.5 GB and Blender, bridge, and Ollama are healthy.
- Blender relaunches with Rosey packed.blend and bridge script only when no Blender process exists. Never relaunches over a live Blender process.
- Heavyweight starts wait for at least 1.5 GB free RAM.
- PeerLink and Orchestrator restart as a pair only when both are down. Partial states are left untouched.
- No outbound calls or prompt/credential collection.
The Dots API is health-monitored on 18799 and starts only when an existing `HF_DOTS_TOKEN` and owner public-key file are present. The watchdog never creates or rotates Dots credentials. Its PeerLink worker remains opt-in through `HF_DOTS_PEERLINK_WORKER=true` and starts only after the PeerLink hub is healthy and the persisted DPAPI PeerLink token is available. The opt-in can also be persisted with `UnifiedField/Dots/Set-HeavenzFire-DotsWorker.ps1 -Enable` and reversed with `-Disable`.
The Browser Platform is started only when Node.js 20.18+, its local Playwright package, and the Chromium executable are already installed. The watchdog never runs npm install or downloads a browser.
- The installer refuses to add a second watchdog when a legacy MCP/bridge scheduled task is present; it leaves existing tasks untouched for explicit reconciliation.
- Install: powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\watchdog\Install-HeavenzFire-Watchdog.ps1
- Remove: Unregister-ScheduledTask -TaskName HeavenzFire-Watchdog -Confirm:$false

The running watchdog process has the previous script loaded in memory. These avatar-supervision changes take effect only after a future controlled restart of the task. Do not restart it while RAM is critical.
