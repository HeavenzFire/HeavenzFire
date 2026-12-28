# Windows Bridge and Remote Worker Fleet

## Start the controller

From the repository root in PowerShell:

```powershell
.\\UnifiedField\\PeerLink\\Start-HeavenzFire-Bridge.ps1
```

The controller starts a loopback-only PeerLink hub, one local inference worker, and the Unified Field 16-role orchestrator. The launcher creates a random 256-bit PeerLink bearer token and stores it encrypted with Windows DPAPI under `%LOCALAPPDATA%\\HeavenzFire\\state\\peerlink-token.dpapi`. The token is never printed or committed. Repeated starts reuse the same token. The orchestrator also requires the existing DPAPI-protected `orchestrator-bearer.dpapi` and `approval-hmac.dpapi` files under `%LOCALAPPDATA%\\HeavenzFire\\Canopy\\secrets` (or valid inherited environment values). The bridge validates and reuses these credentials; it never creates or rotates them. If either is missing or invalid, startup fails closed and leaves existing services untouched.

If an older bridge is already running without the DPAPI token file, do not stop or replace it blindly. Inspect the owning process, scheduled task, and original credential backup first. The launcher deliberately refuses to rotate a live process token.

## Expose the hub for remote workers (optional)

The hub itself remains bound to loopback. To give remote worker machines an HTTPS route, install Cloudflare Tunnel and run:

```powershell
.\\UnifiedField\\PeerLink\\Start-HeavenzFire-PeerLinkTunnel.ps1
```

This creates an outbound quick tunnel to port 18990 and writes its HTTPS URL to `%LOCALAPPDATA%\\HeavenzFire\\state\\peerlink-hub-url.txt`. The URL is temporary and changes when the tunnel restarts. The public health endpoint reveals only worker counts; all worker registration and task routes require the bearer token.

Copy the controller token locally (it is placed on the clipboard, never printed):

```powershell
.\\UnifiedField\\PeerLink\\Copy-HeavenzFire-PeerLinkKey.ps1
```

Treat the token like a password. Do not paste it into chat, source control, logs, or command-line arguments.

## Add a remote worker

On each additional Windows worker machine, clone this repository, install Node.js 18+, and install a local OpenAI-compatible inference runtime (Ollama is supported). For the controller's default low-memory model, install `qwen2.5:0.5b`; `gemma3:1b` is the fallback. The launcher does not download models or spend money. Then run:

```powershell
.\\UnifiedField\\PeerLink\\Start-HeavenzFire-RemoteWorker.ps1 -HubUrl 'https://YOUR-QUICK-TUNNEL.trycloudflare.com' -Model 'YOUR-INSTALLED-MODEL'
```

The worker prompts for the bearer token as a secure input and stores it encrypted with that machine's DPAPI. It connects with the `inference.chat` capability only. It has no shell, filesystem, browser, Git, or privileged task capability. Use a unique peer ID per machine.

The worker's inference endpoint must be loopback-only and OpenAI-compatible at `/v1/chat/completions`. The default is Ollama at `http://127.0.0.1:11434`.

## How swarm concurrency works

Sixteen roles are logical specialists, not sixteen model processes. Before each run, the orchestrator reads `peers_online` and `active_leases` from the hub and caps concurrent role execution to:

`min(manifest.maxParallel, peers_online - active_leases)`

The manifest cap is four. One available worker runs one role at a time; three available workers can run up to three roles concurrently. If no worker is available, the orchestrator returns HTTP 503 and leaves the task approved and undispatched.

Model output remains untrusted and must pass role contracts and deterministic checks. Adding more worker machines increases throughput only when their local models can meet those quality gates.

## Verify and stop

```powershell
Invoke-RestMethod http://127.0.0.1:18990/health
Invoke-RestMethod http://127.0.0.1:18797/health
```

Use Ctrl+C for foreground mode. The default launcher runs the bridge in the background; stop only the Node process whose command line points to `peerlink-windows.cjs`.

## Security

- PeerLink and orchestrator listeners bind only to loopback.
- Remote access is opt-in through an outbound HTTPS tunnel.
- The controller bearer token is DPAPI-protected per Windows user.
- Remote workers can execute inference tasks only; they cannot run commands or access controller files.
- The hub refuses unauthenticated task/worker requests.
- The orchestrator retains task-bound approval and refuses dispatch when worker capacity is zero.
