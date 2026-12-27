[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
$script=Join-Path $PSScriptRoot 'HeavenzFire-Watchdog.ps1'
if(-not(Test-Path $script)){throw "Watchdog script missing: $script"}
$task='HeavenzFire-Watchdog';$ps=(Get-Command powershell.exe -ErrorAction Stop).Source
$arg='-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$script+'"'
$action=New-ScheduledTaskAction -Execute $ps -Argument $arg
$who=[Security.Principal.WindowsIdentity]::GetCurrent().Name
$trigger=New-ScheduledTaskTrigger -AtLogOn -User $who
$settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable
$principal=New-ScheduledTaskPrincipal -UserId $who -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Local-only HeavenzFire watchdog; no outbound telemetry.' -Force|Out-Null
Start-ScheduledTask -TaskName $task;Start-Sleep -Seconds 3
$t=Get-ScheduledTask -TaskName $task;$i=Get-ScheduledTaskInfo -TaskName $task
[pscustomobject]@{TaskName=$t.TaskName;State=$t.State;LastRunTime=$i.LastRunTime;LastTaskResult=$i.LastTaskResult;RunAs=$who;RunLevel='Limited';Script=$script}|Format-List
