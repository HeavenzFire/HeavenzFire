[CmdletBinding()]
param([string]$Namespace = 'default')
$ErrorActionPreference = 'Stop'
if ($Namespace -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$') { throw 'invalid_state_namespace' }
$taskName = 'HeavenzFire-CANOPY-LocalStack'
$launcher = Join-Path $PSScriptRoot 'start-canopy-stack.ps1'
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
if (-not (Test-Path -LiteralPath $launcher)) { throw 'canopy_launcher_not_found' }
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
  throw 'canopy_task_already_exists_inspect_before_replacing'
}
$arguments = '-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "' + $launcher + '" -Namespace "' + $Namespace + '"'
$workingDirectory = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$action = New-ScheduledTaskAction -Execute $powershell -Argument $arguments -WorkingDirectory $workingDirectory
$atLogon = New-ScheduledTaskTrigger -AtLogOn -User $user
$repeat = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 365)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -DontStopOnIdleEnd -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($atLogon,$repeat) -Settings $settings -Principal $principal -Description 'Starts and checks the local-only HeavenzFire Ollama and Guardian-supervised PeerLink, orchestrator, Rootkeeper, and CANOPY stack. User-context DPAPI secrets; no network exposure.' | Out-Null
Start-ScheduledTask -TaskName $taskName
[pscustomobject]@{ task=$taskName; user=$user; logonTrigger=$true; periodicCheck='5 minutes'; runLevel='Limited'; state=(Get-ScheduledTask -TaskName $taskName).State } | ConvertTo-Json -Compress) { throw 'invalid_state_namespace' }
$taskName = 'HeavenzFire-CANOPY-LocalStack'
$launcher = Join-Path $PSScriptRoot 'start-canopy-stack.ps1'
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
if (-not (Test-Path -LiteralPath $launcher)) { throw 'canopy_launcher_not_found' }
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
  throw 'canopy_task_already_exists_inspect_before_replacing'
}
$arguments = '-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "' + $launcher + '" -Namespace "' + $Namespace + '"'
$workingDirectory = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$action = New-ScheduledTaskAction -Execute $powershell -Argument $arguments -WorkingDirectory $workingDirectory
$atLogon = New-ScheduledTaskTrigger -AtLogOn -User $user
$repeat = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 365)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -DontStopOnIdleEnd -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($atLogon,$repeat) -Settings $settings -Principal $principal -Description 'Starts and checks the local-only HeavenzFire Ollama and Guardian-supervised PeerLink, orchestrator, Rootkeeper, and CANOPY stack. User-context DPAPI secrets; no network exposure.' | Out-Null
Start-ScheduledTask -TaskName $taskName
[pscustomobject]@{ task=$taskName; user=$user; logonTrigger=$true; periodicCheck='5 minutes'; runLevel='Limited'; state=(Get-ScheduledTask -TaskName $taskName).State } | ConvertTo-Json -Compress