# Installs a per-user startup Scheduled Task. Does not write credentials.
$ErrorActionPreference='Stop'
$repo=Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$node=(Get-Command node -ErrorAction Stop).Source
$daemon=Join-Path $PSScriptRoot 'zdh-swarm-daemon.cjs'
if(-not (Test-Path $daemon)){throw 'Daemon entrypoint missing'}
if(-not $env:VORTEX_EDGE_TOKEN){throw 'Set VORTEX_EDGE_TOKEN in the service account environment before installation'}
$taskName='HeavenzFire-Swarm-Outbox'
$action=New-ScheduledTaskAction -Execute $node -Argument ('"' + $daemon + '"') -WorkingDirectory $repo
$trigger=New-ScheduledTaskTrigger -AtStartup
$settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
$principal=New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType S4U -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'HeavenzFire authenticated swarm heartbeat and sequential receipt outbox flush' -Force | Out-Null
Write-Host ('Registered task: ' + $taskName)
Write-Host 'No task was started by this installer. Start it explicitly after reviewing the service account environment.'
