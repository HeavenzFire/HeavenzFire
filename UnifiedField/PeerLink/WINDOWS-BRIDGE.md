# Windows Bridge and Remote Worker Fleet

## Start the controller

From the repository root in PowerShell:

```powershell
.\\UnifiedField\\PeerLink\\Start-HeavenzFire-Bridge.ps1
```

The controller starts a loopback-only PeerLink hub, one local inference worker, and the Unified Field 16-role orchestrator. The launcher creates a random 256-bit PeerLink bearer token and stores it encrypted with Windows DPAPI under `%LOCALAPPDATA%\\HeavenzFire\\state\\peerlink-token.dpapi`. The token is never printed or committed. Repeated starts reuse the same token.

If an older bridge is already running without the DPAPI token file, stop that exact bridge process before rerunning the launcher. The launcher deliberately refuses to rotate a live process token.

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

On each additional Windows worker machine, clone this repository, install Node.js 18+, and install a local OpenAI-compatible inference runtime (Ollama is supported). Then run:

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

## Durable MCP watchdog and recovery

The MCP bridge is separately supervised on `127.0.0.1:18888`. From a new checkout, `Initialize-HeavenzFire-MCPKey.ps1` explicitly creates a 384-bit owner credential encrypted for the current Windows user at `%LOCALAPPDATA%\HeavenzFire\state\mcp-token.dpapi` and stores only its SHA-256 verifier in `mcp-token.sha256`. Ordinary launch/restart never creates, rotates, or expires it. Existing bearer clients continue to work while their owner key is unchanged; the explicit revocation command replaces it and requires updating client secret fields, not completing a new OAuth flow.

`Install-HeavenzFire-MCPWatchdogTask.ps1` updates a single existing scheduled task that launches this MCP or creates `HeavenzFire MCP Watchdog`. The task runs at current-user logon in an interactive PowerShell window (`-NoExit`), not as a hidden MCP-only task. The visible script runs `mcp-watchdog.cjs`; it writes JSONL start/stop/health-failure/restart/backoff/escalation events to `%LOCALAPPDATA%\HeavenzFire\logs\mcp-watchdog.jsonl`. The process lock is `%LOCALAPPDATA%\HeavenzFire\state\mcp-watchdog.lock`; a lock with a dead PID is reclaimed, a live PID prevents duplicates, and malformed locks fail closed for operator inspection.

The watchdog checks both the canonical health contract and TCP listener, restarts only the MCP Node child it itself spawned, and uses exponential backoff capped at 60 seconds with jitter and at most five restart attempts per ten-minute window. It never searches for or terminates Blender/Talk processes. If port 18888 belongs to an unverified process, or the restart limit is reached, it writes an escalation audit event and stops rather than killing the process. The owner verifier is reread each cycle; explicit owner-key replacement causes the owned MCP child to restart with the new verifier. The former bearer stops working once that restart occurs.

### Apply the branch and perform kill-recovery

Run this single block in a visible Windows PowerShell window from the root of an existing HeavenzFire clone. It assumes the branch has been pushed to `origin`. A legacy installation without `mcp-token.sha256` must explicitly replace its prior bearer once; the block copies the new key to the clipboard for the client secret field. No token is printed. The block stops a port-18888 process only after verifying its executable and command line are the repository MCP Node entry, then performs the requested supervised kill/recovery check on that same verified listener.

```powershell
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath '.git')) { throw 'Run this block from the HeavenzFire repository root.' }
$Branch = 'fix/heavenzfire-mcp-persistence-watchdog'
git fetch origin $Branch
if ($LASTEXITCODE -ne 0) { throw 'Could not fetch the implementation branch.' }
git switch --track -c $Branch ("origin/" + $Branch)
if ($LASTEXITCODE -ne 0) { throw 'Could not switch to the implementation branch; preserve and inspect any existing local branch.' }
git pull --ff-only origin $Branch
if ($LASTEXITCODE -ne 0) { throw 'Could not fast-forward the implementation branch.' }

$PeerLink = Join-Path (Get-Location) 'UnifiedField\PeerLink'
$Entry = (Resolve-Path (Join-Path $PeerLink 'heavenzfire-mcp.cjs')).Path
$TaskName = & (Join-Path $PeerLink 'Install-HeavenzFire-MCPWatchdogTask.ps1')
$Task = Get-ScheduledTask -TaskName $TaskName -ErrorAction Stop
if ($Task.State -eq 'Running') { Stop-ScheduledTask -TaskName $TaskName }

$Listeners = @(Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -Unique)
foreach ($ListenerPid in $Listeners) {
    $Process = Get-CimInstance Win32_Process -Filter "ProcessId = $ListenerPid"
    if (-not $Process -or [IO.Path]::GetFileName($Process.ExecutablePath) -notin @('node.exe','node') -or
        $Process.CommandLine -notlike ('*' + $Entry + '*')) {
        throw "Port 18888 PID $ListenerPid was not verified as this repository's MCP Node process; it was not stopped."
    }
    Stop-Process -Id $ListenerPid -Force
}
for ($i = 0; $i -lt 20 -and (Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue); $i++) {
    Start-Sleep -Milliseconds 250
}
if (Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction SilentlyContinue) {
    throw 'Port 18888 did not become free after stopping only the verified MCP process.'
}

$State = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state'
$Lock = Join-Path $State 'mcp-watchdog.lock'
if (Test-Path -LiteralPath $Lock) {
    $Owner = Get-Content -LiteralPath $Lock -Raw | ConvertFrom-Json
    if (Get-Process -Id ([int]$Owner.pid) -ErrorAction SilentlyContinue) {
        throw 'A watchdog process is still alive; do not remove its lock or start a duplicate.'
    }
    Remove-Item -LiteralPath $Lock -Force
}
$Key = Join-Path $State 'mcp-token.dpapi'
$Verifier = Join-Path $State 'mcp-token.sha256'
if ((Test-Path -LiteralPath $Key) -and -not (Test-Path -LiteralPath $Verifier)) {
    Write-Warning 'Legacy credential has no verifier sidecar; explicitly replacing it once. Existing client bearer secrets must be updated.'
    & (Join-Path $PeerLink 'Initialize-HeavenzFire-MCPKey.ps1') -ReplaceExisting
} else {
    & (Join-Path $PeerLink 'Initialize-HeavenzFire-MCPKey.ps1')
}
& (Join-Path $PeerLink 'Copy-HeavenzFire-MCPKey.ps1')
Start-ScheduledTask -TaskName $TaskName

$Healthy = $false
for ($i = 0; $i -lt 60; $i++) {
    try {
        $Health = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 2
        if ($Health.ok -and $Health.service -eq 'heavenzfire-mcp' -and
            $Health.port -eq 18888 -and $Health.listener -and
            $Health.credential.configured -and $Health.watchdog.status -eq 'supervised') {
            $Healthy = $true
            break
        }
    } catch {}
    Start-Sleep -Seconds 1
}
if (-not $Healthy) { throw 'Supervised MCP did not become healthy on port 18888; inspect the visible watchdog window and audit log.' }
Write-Host 'Initial supervised health check passed. Paste the clipboard key into the MCP client secret field if the owner key was newly enrolled/replaced.'

$Before = Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction Stop |
    Select-Object -First 1 -ExpandProperty OwningProcess
$McpProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $Before"
if (-not $McpProcess -or [IO.Path]::GetFileName($McpProcess.ExecutablePath) -notin @('node.exe','node') -or
    $McpProcess.CommandLine -notlike ('*' + $Entry + '*')) {
    throw 'Kill-recovery check aborted: listener was not verified as the repository MCP Node process.'
}
Stop-Process -Id $Before -Force
$Recovered = $false
for ($i = 0; $i -lt 60; $i++) {
    try {
        $Health = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 2
        if ($Health.ok -and $Health.service -eq 'heavenzfire-mcp' -and
            $Health.port -eq 18888 -and $Health.listener -and
            $Health.watchdog.status -eq 'supervised') {
            $Recovered = $true
            break
        }
    } catch {}
    Start-Sleep -Seconds 1
}
if (-not $Recovered) { throw 'Watchdog did not recover MCP health after the verified listener was stopped; inspect the visible watchdog window and audit log.' }
$After = Get-NetTCPConnection -LocalPort 18888 -State Listen -ErrorAction Stop |
    Select-Object -First 1 -ExpandProperty OwningProcess
Write-Host "Kill-recovery passed: verified MCP PID $Before was replaced by supervised listener PID $After."
```

For subsequent explicit owner revocation, run `.\UnifiedField\PeerLink\Revoke-HeavenzFire-MCPKey.ps1 -RevokeCurrent` from the repository root, then run `.\UnifiedField\PeerLink\Copy-HeavenzFire-MCPKey.ps1` and update the MCP client's bearer secret. The watchdog notices the verifier change and restarts only its owned MCP child; no fresh OAuth flow is needed.

The MCP bridge's optional OAuth adapter state is a JSON document with an `accessTokens` array and `expiresAt` or `expires_at` fields. Expired entries are pruned at startup; malformed JSON/schema/expiry is diagnosed as corrupt and fails closed, distinct from the `expired_pruned` event. This repository currently contains no OAuth client-state loader or `oauth-clients.example.json`, so pruning is applied only when an integrating adapter explicitly supplies `HF_MCP_OAUTH_STATE_FILE`.

`Start-HeavenzFire-GPT.ps1` is present in the repository under `services/heavenzfire-api/`; this MCP change does not touch it. No Blender or Talk scripts/processes are managed by the watchdog.
