[CmdletBinding()]
param([string]$InstallRoot = (Join-Path $env:LOCALAPPDATA 'HeavenzFire\BlackSwan'))

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$SourceRoot = $PSScriptRoot
$Required = @('profile.json', 'poller.cjs', 'egress-policy.cjs', 'README.md')
foreach ($Name in $Required) {
    if (-not (Test-Path -LiteralPath (Join-Path $SourceRoot $Name))) { throw "Migration pack is incomplete: $Name" }
}
New-Item -ItemType Directory -Path $InstallRoot -Force | Out-Null
Copy-Item -Path (Join-Path $SourceRoot '*') -Destination $InstallRoot -Recurse -Force
$State = Join-Path $InstallRoot 'state'
New-Item -ItemType Directory -Path $State -Force | Out-Null
Write-Host "BLACK SWAN migration pack installed at $InstallRoot"
Write-Host 'No service was started; no model was downloaded; no firewall or startup settings were changed.'
Write-Host 'Next: run Start-BlackSwan.ps1 -PreflightOnly from the repository, or use the installed README.'
