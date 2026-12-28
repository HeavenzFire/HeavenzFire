[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$Script = Join-Path $PSScriptRoot 'Start-HeavenzFire-MCPWatchdog.ps1'
$LegacyLauncher = Join-Path $PSScriptRoot 'Start-HeavenzFire-MCP.ps1'
$Entry = Join-Path $PSScriptRoot 'heavenzfire-mcp.cjs'
$WatchdogEntry = Join-Path $PSScriptRoot 'mcp-watchdog.cjs'
$Candidates = @(Get-ScheduledTask | Where-Object {
    $ActionText = @($_.Actions | ForEach-Object { [string]$_.Arguments + ' ' + [string]$_.Execute }) -join ' '
    $ActionText.Contains($LegacyLauncher) -or $ActionText.Contains($Entry) -or $ActionText.Contains($WatchdogEntry)
})
if ($Candidates.Count -gt 1) {
    throw 'Multiple existing MCP scheduled tasks were found. Inspect them and leave exactly one before running this installer.'
}
$TaskName = if ($Candidates.Count -eq 1) { $Candidates[0].TaskName } else { 'HeavenzFire MCP Watchdog' }
$PowerShell = (Get-Command powershell.exe -ErrorAction Stop).Source
$Action = New-ScheduledTaskAction -Execute $PowerShell -Argument ('-NoLogo -NoProfile -ExecutionPolicy Bypass -NoExit -File "' + $Script + '"')
$CurrentUser = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $CurrentUser
$Settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 0
$Principal = New-ScheduledTaskPrincipal -UserId $CurrentUser -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Principal $Principal -Force | Out-Null
Write-Host "Installed '$TaskName' for the current user at logon."
Write-Host 'The task opens a visible PowerShell window and runs the watchdog (not a hidden MCP-only task).'
Write-Output $TaskName
