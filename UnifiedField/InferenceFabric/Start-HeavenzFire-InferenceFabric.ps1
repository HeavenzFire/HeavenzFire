[CmdletBinding()]
param(
    [ValidateSet('Start','Status')]
    [string]$Action = 'Start'
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$Root = $PSScriptRoot
$Server = Join-Path $Root 'heavenzfire-inference-fabric.cjs'
$State = Join-Path $Root 'inference-fabric'
$PidFile = Join-Path $State 'fabric.pid'
$LogFile = Join-Path $State 'fabric.log'
$Base = 'http://127.0.0.1:11820'
New-Item -ItemType Directory -Force -Path $State | Out-Null
function Get-FabricHealth {
    try { return Invoke-RestMethod -Uri "$Base/health" -TimeoutSec 5 } catch { return $null }
}
if ($Action -eq 'Status') {
    $h = Get-FabricHealth
    if ($null -eq $h) { Write-Output 'FABRIC=NOT_RUNNING'; exit 2 }
    $h | ConvertTo-Json -Depth 8
    exit 0
}
if (-not (Test-Path -LiteralPath $Server)) { throw "Server source missing: $Server" }
$node = (Get-Command node -ErrorAction Stop).Source
$env:HEAVENZFIRE_FABRIC_DEFAULT_MODEL = 'qwen2.5:0.5b'
$env:HEAVENZFIRE_FABRIC_OLLAMA_NUM_GPU = '0'
$env:HEAVENZFIRE_FABRIC_OLLAMA_NUM_CTX = '512'
& $node --check $Server
if ($LASTEXITCODE -ne 0) { throw "Node syntax check failed: exit $LASTEXITCODE" }
$existing = Get-NetTCPConnection -LocalPort 11820 -State Listen -ErrorAction SilentlyContinue
if ($existing) {
    $health = Get-FabricHealth
    if ($null -eq $health) { throw "Port 11820 is occupied by PID $($existing[0].OwningProcess); refusing to stop or replace it." }
    $health | ConvertTo-Json -Depth 8
    if ($health.providers_ready -ne 2) { throw 'Existing fabric process is degraded: expected two healthy providers before reporting success.' }
    exit 0
}
$ollama = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 5
$llama = Invoke-RestMethod -Uri 'http://127.0.0.1:11801/v1/models' -TimeoutSec 5
if (-not ($ollama.models | Where-Object name -eq 'qwen2.5:0.5b')) { throw 'Required Ollama model qwen2.5:0.5b is unavailable.' }
if (-not ($llama.data | Where-Object id -eq 'heavenzfire-qwen-0.5b')) { throw 'Required llama.cpp model heavenzfire-qwen-0.5b is unavailable.' }
$p = Start-Process -FilePath $node -ArgumentList @('"' + $Server + '"') -WorkingDirectory $Root -WindowStyle Hidden -PassThru -RedirectStandardOutput $LogFile -RedirectStandardError ($LogFile + '.err')
Set-Content -LiteralPath $PidFile -Value $p.Id -Encoding ASCII
$deadline = [DateTime]::UtcNow.AddSeconds(20)
do {
    Start-Sleep -Milliseconds 500
    $health = Get-FabricHealth
    if ($null -ne $health) {
        $health | ConvertTo-Json -Depth 8
        if ($health.providers_ready -ne 2) { throw 'Fabric started but both inference providers are not healthy.' }
        Write-Output "FABRIC_PID=$($p.Id)"
        Write-Output "FABRIC_LOG=$LogFile"
        exit 0
    }
    if ($p.HasExited) { throw "Fabric process exited with code $($p.ExitCode). See $LogFile and $LogFile.err" }
} while ([DateTime]::UtcNow -lt $deadline)
throw "Fabric did not become healthy within 20 seconds. See $LogFile and $LogFile.err"