#requires -Version 5.1
[CmdletBinding()]
param(
  [ValidateSet('heavenzfire-unified','heavenzfire-fast')]
  [string]$Model = 'heavenzfire-unified'
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$FabricBase = 'http://127.0.0.1:11820'
$BridgeBase = 'http://127.0.0.1:18995'
$InferenceUrl = $FabricBase + '/v1/chat/completions'
$AppUrl = $BridgeBase + '/intelligence/'
$FabricScript = Join-Path $PSScriptRoot '..\InferenceFabric\Start-HeavenzFire-InferenceFabric.ps1'
$BridgeScript = Join-Path $PSScriptRoot 'Start-DevToolsSnapshotBridge.ps1'
$ProviderName = if ($Model -eq 'heavenzfire-unified') { 'ollama' } else { 'llamacpp' }

function Get-LocalHealth {
  param([Parameter(Mandatory=$true)][string]$Url)
  try { return Invoke-RestMethod -Uri $Url -TimeoutSec 3 }
  catch { return $null }
}

function Invoke-LocalLauncher {
  param(
    [Parameter(Mandatory=$true)][string]$Path,
    [string[]]$Arguments = @()
  )
  if (-not (Test-Path -LiteralPath $Path)) { throw "Launcher not found: $Path" }
  $powershell = (Get-Command 'powershell.exe' -ErrorAction Stop).Source
  $launchArguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $Path + '"')) + $Arguments
  $process = Start-Process -FilePath $powershell -ArgumentList $launchArguments -Wait -PassThru -NoNewWindow
  if ($process.ExitCode -ne 0) {
    throw "Launcher failed with exit code $($process.ExitCode): $Path"
  }
}

# Use one explicitly selected local provider. The general fabric launcher remains strict by default.
$fabric = Get-LocalHealth -Url ($FabricBase + '/health')
if ($null -eq $fabric) {
  Invoke-LocalLauncher -Path $FabricScript -Arguments @('-AllowDegraded', '-RequiredModel', $Model)
  $fabric = Get-LocalHealth -Url ($FabricBase + '/health')
}
if ($null -eq $fabric -or [int]$fabric.providers_ready -lt 1 -or $null -eq $fabric.providers) {
  throw 'Inference Fabric has no healthy local provider. Browser Intelligence was not opened.'
}
$selectedProvider = $fabric.providers.$ProviderName
if ($null -eq $selectedProvider -or -not $selectedProvider.ok) {
  throw "Selected provider $ProviderName is not healthy. Choose an available explicit model; no automatic substitution is performed."
}
$modelInventory = Get-LocalHealth -Url ($FabricBase + '/v1/models')
$availableModels = @()
if ($null -ne $modelInventory -and $null -ne $modelInventory.data) {
  $availableModels = @($modelInventory.data | ForEach-Object { $_.id })
}
if ($availableModels -notcontains $Model) {
  throw "Selected model $Model is not present in the live Fabric model inventory. No model substitution was performed."
}

# The browser bridge proxies to the canonical loopback fabric endpoint.
$env:HF_BROWSER_INTELLIGENCE_INFERENCE_URL = $InferenceUrl
$env:HF_BROWSER_INTELLIGENCE_MODEL = $Model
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
if ($bridge.inference_model -ne $Model) {
  throw "Bridge is already configured for model $($bridge.inference_model), not $Model. Nothing was stopped or replaced; inspect it before restarting."
}

Start-Process -FilePath $AppUrl
Write-Output 'BROWSER_INTELLIGENCE=READY'
Write-Output ('INFERENCE_FABRIC=' + $FabricBase)
Write-Output ('PROVIDERS_READY=' + $fabric.providers_ready)
Write-Output ('SELECTED_PROVIDER=' + $ProviderName)
Write-Output ('SELECTED_MODEL=' + $Model)
Write-Output ('FABRIC_DEGRADED=' + [string]([int]$fabric.providers_ready -lt 2))
Write-Output ('DEVTOOLS_BRIDGE=' + $BridgeBase)
Write-Output ('APP=' + $AppUrl)
