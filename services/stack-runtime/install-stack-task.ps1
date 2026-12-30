[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$taskName = 'HeavenzFire-StackRuntime'
$launcher = Join-Path $PSScriptRoot 'start_stack.ps1'
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
if (-not (Test-Path -LiteralPath $launcher)) { throw 'stack_runtime_launcher_missing' }
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) { throw 'stack_runtime_task_exists_inspect_before_replacing' }
$arguments = '-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "' + $launcher + '"'
$workingDirectory = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$action = New-ScheduledTaskAction -Execute $powershell -Argument $arguments -WorkingDirectory $workingDirectory
$atLogon = New-ScheduledTaskTrigger -AtLogOn -User $user
$repeat = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 365)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -DontStopOnIdleEnd -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 4) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($atLogon,$repeat) -Settings $settings -Principal $principal -Description 'Starts local HeavenzFire MCP, CANOPY-supervised PeerLink/orchestrator and Avatar Body after a 1536 MiB RAM admission check. Limited current-user context; no public tunnel or shell enablement.' | Out-Null
[pscustomobject]@{task=$taskName;user=$user;trigger='AtLogOn plus every 5 minutes';runLevel='Limited';restartCount=3;state=(Get-ScheduledTask -TaskName $taskName).State;rebootSurvival='SCHEDULED_NOT_YET_PROVEN'}|ConvertTo-Json -Compress
