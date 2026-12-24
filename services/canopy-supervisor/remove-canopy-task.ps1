[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$taskName = 'HeavenzFire-CANOPY-LocalStack'
$task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if (-not $task) { Write-Output 'CANOPY_TASK_NOT_INSTALLED'; exit 0 }
Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
Write-Output 'CANOPY_TASK_REMOVED; running services were not stopped'