[CmdletBinding()]
param(
    [ValidateSet('Start','Status')]
    [string]$Action = 'Start',
    [switch]$AllowDegraded,
    [ValidateSet('heavenzfire-unified','heavenzfire-fast')]
    [string]$RequiredModel = 'heavenzfire-unified'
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
function Get-ProviderInventory {
    param([Parameter(Mandatory=$true)][string]$Url)
    try { return Invoke-RestMethod -Uri $Url -TimeoutSec 5 } catch { return $null }
}
function Test-ModelPresent {
    param([object]$Inventory, [string]$Collection, [string]$Property, [string]$Name)
    if ($null -eq $Inventory) { return $false }
    $items = $Inventory.$Collection
    if ($null -eq $items) { return $false }
    return [bool]($items | Where-Object { $_.$Property -eq $Name } | Select-Object -First 1)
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

$minimumReady = if ($AllowDegraded) { 1 } else { 2 }
$existing = Get-NetTCPConnection -LocalPort 11820 -State Listen -ErrorAction SilentlyContinue
if ($existing) {
    $health = Get-FabricHealth
    if ($null -eq $health) { throw "Port 11820 is occupied by PID $($existing[0].OwningProcess); refusing to stop or replace it." }
    $health | ConvertTo-Json -Depth 8
    if ([int]$health.providers_ready -lt $minimumReady) {
        if ($AllowDegraded) { throw 'Existing fabric has no healthy provider; refusing to replace it.' }
        throw 'Existing fabric is degraded: strict mode requires two healthy providers.'
    }
    if ($AllowDegraded -and [int]$health.providers_ready -lt 2) {
        Write-Output 'FABRIC_DEGRADED=TRUE'
    }
    exit 0
}

$ollama = Get-ProviderInventory -Url 'http://127.0.0.1:11434/api/tags'
$llama = Get-ProviderInventory -Url 'http://127.0.0.1:11801/v1/models'
$ollamaReady = Test-ModelPresent -Inventory $ollama -Collection 'models' -Property 'name' -Name 'qwen2.5:0.5b'
$llamaReady = Test-ModelPresent -Inventory $llama -Collection 'data' -Property 'id' -Name 'heavenzfire-qwen-0.5b'

if (-not $AllowDegraded -and (-not $ollamaReady -or -not $llamaReady)) {
    throw 'Strict mode requires Ollama qwen2.5:0.5b and llama.cpp heavenzfire-qwen-0.5b to be available.'
}
if ($AllowDegraded) {
    if ($RequiredModel -eq 'heavenzfire-unified' -and -not $ollamaReady) {
        throw 'Selected model heavenzfire-unified requires the local Ollama qwen2.5:0.5b model.'
    }
    if ($RequiredModel -eq 'heavenzfire-fast' -and -not $llamaReady) {
        throw 'Selected model heavenzfire-fast requires the local llama.cpp heavenzfire-qwen-0.5b model.'
    }
}

$p = Start-Process -FilePath $node -ArgumentList @('"' + $Server + '"') -WorkingDirectory $Root -WindowStyle Hidden -PassThru -RedirectStandardOutput $LogFile -RedirectStandardError ($LogFile + '.err')
Set-Content -LiteralPath $PidFile -Value $p.Id -Encoding ASCII
$deadline = [DateTime]::UtcNow.AddSeconds(20)
do {
    Start-Sleep -Milliseconds 500
    $health = Get-FabricHealth
    if ($null -ne $health) {
        $health | ConvertTo-Json -Depth 8
        if ([int]$health.providers_ready -lt $minimumReady) {
            throw "Fabric started with $($health.providers_ready) healthy provider(s); required $minimumReady."
        }
        if ([int]$health.providers_ready -lt 2) { Write-Output 'FABRIC_DEGRADED=TRUE' }
        Write-Output "FABRIC_PID=$($p.Id)"
        Write-Output "FABRIC_LOG=$LogFile"
        exit 0
    }
    if ($p.HasExited) { throw "Fabric process exited with code $($p.ExitCode). See $LogFile and $LogFile.err" }
} while ([DateTime]::UtcNow -lt $deadline)
throw "Fabric did not become healthy within 20 seconds. See $LogFile and $LogFile.err"
