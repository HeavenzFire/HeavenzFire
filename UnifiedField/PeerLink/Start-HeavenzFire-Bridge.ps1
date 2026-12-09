[CmdletBinding()]
param([switch]$Foreground)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Entry = Join-Path $PSScriptRoot 'peerlink-windows.cjs'
$Node = Get-Command node -ErrorAction SilentlyContinue
if (-not $Node) { throw 'Node.js 18+ is required. Install Node.js, then rerun this launcher.' }

$Version = (& node --version).Trim()
if ($Version -notmatch '^v(18|19|2[0-9])\.') { throw "Node.js 18 or later is required. Detected: $Version" }
if (-not (Test-Path -LiteralPath $Entry)) { throw "Bridge entrypoint not found: $Entry" }

$PeerPort = if ($env:HF_PEERLINK_PORT) { [int]$env:HF_PEERLINK_PORT } else { 18990 }
$OrchestratorPort = if ($env:HF_ORCHESTRATOR_PORT) { [int]$env:HF_ORCHESTRATOR_PORT } else { 18797 }
$RuntimeUrl = if ($env:HF_PEERLINK_INFERENCE_URL) { $env:HF_PEERLINK_INFERENCE_URL } else { 'http://127.0.0.1:11434' }
$ModelWasSpecified = [bool]($env:HF_PEERLINK_MODEL -or $env:HF_LOCAL_MODEL)
$Model = if ($env:HF_PEERLINK_MODEL) { $env:HF_PEERLINK_MODEL } elseif ($env:HF_LOCAL_MODEL) { $env:HF_LOCAL_MODEL } else { 'heavenzfire-runtime:latest' }

$PeerAlreadyUp = $false
$OrchestratorAlreadyUp = $false
try {
    $Health = Invoke-RestMethod "http://127.0.0.1:$PeerPort/health" -TimeoutSec 2
    if ($Health.service -eq 'heavenzfire-peerlink-hub') { $PeerAlreadyUp = $true }
    else { throw "Port $PeerPort is occupied by another service. Refusing to replace it." }
} catch {
    if ($_.Exception.Message -like 'Port * is occupied*') { throw }
}
try {
    $Health = Invoke-RestMethod "http://127.0.0.1:$OrchestratorPort/health" -TimeoutSec 2
    if ($Health.service -eq 'heavenzfire-local-16-agent-orchestrator') { $OrchestratorAlreadyUp = $true }
    else { throw "Port $OrchestratorPort is occupied by another service. Refusing to replace it." }
} catch {
    if ($_.Exception.Message -like 'Port * is occupied*') { throw }
}

if ($PeerAlreadyUp -and $OrchestratorAlreadyUp) {
    Write-Host 'HeavenzFire Bridge is already running.' -ForegroundColor Green
    exit 0
}
if ($PeerAlreadyUp -or $OrchestratorAlreadyUp) {
    throw 'Only part of the bridge is running. Inspect the existing service before restarting; this launcher will not kill or replace it.'
}

$Runtime = [Uri]$RuntimeUrl
if ($Runtime.Host -in @('127.0.0.1', 'localhost', '::1') -and $Runtime.Port -eq 11434) {
    try { $Tags = Invoke-RestMethod -Uri ($RuntimeUrl.TrimEnd('/') + '/api/tags') -TimeoutSec 4 }
    catch { throw "Local Ollama is not responding at $RuntimeUrl. Start Ollama or set HF_PEERLINK_INFERENCE_URL to your local OpenAI-compatible inference endpoint." }
    $Installed = @($Tags.models | ForEach-Object { if ($_.name) { $_.name } elseif ($_.model) { $_.model } } | Where-Object { $_ })
    if ($Installed -notcontains $Model) {
        if (-not $ModelWasSpecified -and $Installed.Count -gt 0) {
            $Model = $Installed[0]
            Write-Host "Auto-selected installed Ollama model: $Model" -ForegroundColor Green
        } elseif ($Installed.Count -eq 0) {
            throw 'Ollama is running but has no installed models. Install a model, then launch the bridge again.'
        } else {
            throw "Configured model '$Model' is not installed. Set HF_PEERLINK_MODEL to one of: $($Installed -join ', ')"
        }
    }
}

$Random = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($Random) } finally { $rng.Dispose() }
$env:HF_PEERLINK_TOKEN = ([BitConverter]::ToString($Random)).Replace('-', '').ToLowerInvariant()
[Array]::Clear($Random, 0, $Random.Length)

$env:HF_PEERLINK_HOST = '127.0.0.1'
$env:HF_PEERLINK_PORT = [string]$PeerPort
$env:HF_PEERLINK_INFERENCE_URL = $RuntimeUrl
$env:HF_PEERLINK_MODEL = $Model
$env:HF_PEERLINK_PEER_ID = 'windows-' + ($env:COMPUTERNAME -replace '[^A-Za-z0-9._-]', '-')
$StateDir = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state'
New-Item -ItemType Directory -Path $StateDir -Force | Out-Null
$env:HF_PEERLINK_JOURNAL = Join-Path $StateDir 'peerlink-events.jsonl'
$env:HF_ORCHESTRATOR_HOST = '127.0.0.1'
$env:HF_ORCHESTRATOR_PORT = [string]$OrchestratorPort
$env:HF_ORCHESTRATOR_PROVIDER = 'peerlink'
$env:HF_LOCAL_MODEL = $Model
$env:HF_TASK_LEDGER_PATH = Join-Path $StateDir 'tasks.jsonl'

$LogDir = Join-Path $env:LOCALAPPDATA 'HeavenzFire\logs'
New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
$Stdout = Join-Path $LogDir 'bridge.stdout.log'
$Stderr = Join-Path $LogDir 'bridge.stderr.log'

Write-Host 'Launching HeavenzFire Bridge...' -ForegroundColor Cyan
Write-Host "PeerLink:     http://127.0.0.1:$PeerPort"
Write-Host "Orchestrator: http://127.0.0.1:$OrchestratorPort"
Write-Host "Inference:    $RuntimeUrl"
Write-Host "Model:        $Model"
Write-Host 'Security: loopback-only; inference.chat capability; no remote shell or filesystem access.'

if ($Foreground) {
    Push-Location $RepoRoot
    try { & node $Entry } finally { Pop-Location }
    exit $LASTEXITCODE
}

$Process = Start-Process -FilePath $Node.Source -ArgumentList ('"' + $Entry + '"') -WorkingDirectory $RepoRoot -PassThru -WindowStyle Hidden -RedirectStandardOutput $Stdout -RedirectStandardError $Stderr

$Ready = $false
for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 500
    try {
        $PeerHealth = Invoke-RestMethod "http://127.0.0.1:$PeerPort/health" -TimeoutSec 1
        $OrchestratorHealth = Invoke-RestMethod "http://127.0.0.1:$OrchestratorPort/health" -TimeoutSec 1
        if ($PeerHealth.service -eq 'heavenzfire-peerlink-hub' -and
            $OrchestratorHealth.service -eq 'heavenzfire-local-16-agent-orchestrator' -and
            $OrchestratorHealth.provider -eq 'peerlink') {
            $Ready = $true
            break
        }
    } catch {}
    if ($Process.HasExited) { break }
}

if (-not $Ready) {
    $ErrorTail = if (Test-Path $Stderr) { Get-Content $Stderr -Tail 30 } else { @() }
    Write-Host 'Bridge did not pass both health checks.' -ForegroundColor Red
    if ($ErrorTail) { $ErrorTail | ForEach-Object { Write-Host $_ } }
    Write-Host "Logs: $Stdout ; $Stderr"
    if ($Process.HasExited) { throw "Bridge process exited with code $($Process.ExitCode)." }
    throw 'Bridge startup timed out. Inspect the logs before retrying.'
}

Write-Host '[READY] HeavenzFire Bridge is running.' -ForegroundColor Green
Write-Host "Process ID: $($Process.Id)"
Write-Host "PeerLink health: http://127.0.0.1:$PeerPort/health"
Write-Host "Orchestrator health: http://127.0.0.1:$OrchestratorPort/health"
Write-Host "Logs: $LogDir"
