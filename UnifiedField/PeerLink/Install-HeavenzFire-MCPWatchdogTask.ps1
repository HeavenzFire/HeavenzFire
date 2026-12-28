[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$Installer = Join-Path $PSScriptRoot '..\..\tools\watchdog\Install-HeavenzFire-Watchdog.ps1'
$Installer = (Resolve-Path -LiteralPath $Installer).Path
Write-Host 'Delegating to the preservation-first watchdog installer.'
Write-Host 'Existing MCP/bridge scheduled tasks are inspected and never overwritten.'
& $Installer
