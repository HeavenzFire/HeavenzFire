#requires -Version 5.1
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$FabricBase = 'http://127.0.0.1:11820'
$BridgeBase = 'http://127.0.0.1:18995'
$InferenceUrl = $FabricBase + '/v1/chat/completions'
$AppUrl = $BridgeBase + '/intelligence/'
$FabricScript = Join-Path $PSScriptRoot '..\InferenceFabric\Start-HeavenzFire-InferenceFabric.ps1'
$BridgeScript = Join-Path $PSScriptRoot 'Start-DevToolsSnapshotBridge.ps1'

function Get-LocalHealth {
  param([Parameter(Mandatory=$true)][string]$Url)
  try { return Invoke-RestMethod -Uri $Url -TimeoutSec 3 }
  catch { return $null }
}

function Invoke-LocalLauncher {
  param([Parameter(Mandatory=$true)][string]$Path)
  if (-not (Test-Path -LiteralPath $Path)) { throw "Launcher not found: $Path" }
  $powershell = (Get-Command 'powershell.exe' -ErrorAction Stop).Source
  $process = Start-Process -FilePath $powershell -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $Path + '"')
  ) -Wait -PassThru -NoNewWindow
  if ($process.ExitCode -ne 0) {
    throw "Launcher failed with exit code $($process.ExitCode): $Path"
  }
}

# Bring up the real, loopback-only inference fabric. Its own launcher verifies both providers.
$fabric = Get-LocalHealth -Url ($FabricBase + '/health')
if ($null -eq $fabric) {
  Invoke-LocalLauncher -Path $FabricScript
  $fabric = Get-LocalHealth -Url ($FabricBase + '/health')
}
if ($null -eq $fabric -or -not $fabric.ok -or $fabric.providers_ready -ne 2) {
  throw 'Inference Fabric is not healthy with both configured providers. Browser Intelligence was not opened.'
}

# The browser bridge proxies to the canonical fabric endpoint; no second model gateway is required.
$env:HF_BROWSER_INTELLIGENCE_INFERENCE_URL = $InferenceUrl
$bridge = Get-LocalHealth -Url ($BridgeBase + '/health')
if ($null -eq $bridge) {
  Invoke-LocalLauncher -Path $BridgeScript
  $bridge = Get-LocalHealth -Url ($BridgeBase + '/health')
}
if ($null -eq $bridge -or -not $bridge.ok -or
    $bridge.service -ne 'heavenzfire-devtools-snapshot-bridge') {
  throw 'DevTools Snapshot Bridge did not become healthy.'
}
if ($bridge.inference_upstream -ne $InferenceUrl) {
  throw "Bridge is already running with a different inference endpoint ($($bridge.inference_upstream)). Nothing was stopped or replaced; inspect it before restarting."
}

Start-Process -FilePath $AppUrl
Write-Output 'BROWSER_INTELLIGENCE=READY'
Write-Output ('INFERENCE_FABRIC=' + $FabricBase)
Write-Output ('PROVIDERS_READY=' + $fabric.providers_ready)
Write-Output ('DEVTOOLS_BRIDGE=' + $BridgeBase)
Write-Output ('APP=' + $AppUrl)
