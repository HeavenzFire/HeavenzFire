[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
$script=(Resolve-Path (Join-Path $PSScriptRoot 'HeavenzFire-Watchdog.ps1')).Path
$task='HeavenzFire-Watchdog'
$ps=(Get-Command powershell.exe -ErrorAction Stop).Source
$who=[Security.Principal.WindowsIdentity]::GetCurrent().Name

$managedTasks=@(Get-ScheduledTask | Where-Object {
    $text=@($_.Actions | ForEach-Object { [string]$_.Execute + ' ' + [string]$_.Arguments }) -join ' '
    $text.Contains('Start-HeavenzFire-MCP.ps1') -or $text.Contains('Start-HeavenzFire-Bridge.ps1') -or $text.Contains('Start-HeavenzFire-MCPWatchdog.ps1') -or $text.Contains('mcp-watchdog.cjs') -or $text.Contains('HeavenzFire-Watchdog.ps1')
})
$unexpected=@($managedTasks | Where-Object { $_.TaskName -ne $task })
if($unexpected.Count -gt 0){
    $names=($unexpected | ForEach-Object {$_.TaskName}) -join ', '
    throw "Existing legacy MCP/bridge task(s) found: $names. They were left untouched; inspect and reconcile before installing another watchdog."
}

$existing=Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
if($existing){
    $actionText=@($existing.Actions | ForEach-Object { [string]$_.Execute + ' ' + [string]$_.Arguments }) -join ' '
    if($actionText.IndexOf($script,[StringComparison]::OrdinalIgnoreCase) -lt 0){
        throw "Existing task '$task' points to a different script. It was not overwritten or started."
    }
    if($existing.State -ne 'Running'){
        Start-ScheduledTask -TaskName $task
        Start-Sleep -Seconds 3
    }
    $taskInfo=Get-ScheduledTaskInfo -TaskName $task
    $verified=Get-ScheduledTask -TaskName $task
    [pscustomobject]@{
        TaskName=$verified.TaskName
        State=$verified.State
        LastRunTime=$taskInfo.LastRunTime
        LastTaskResult=$taskInfo.LastTaskResult
        RunAs=$who
        RunLevel='Existing task preserved'
        Script=$script
        Action='Existing matching task reused; no overwrite'
    } | Format-List
    if($verified.State -ne 'Running'){throw "Existing task '$task' did not reach Running state."}
    return
}

$arg='-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$script+'"'
$action=New-ScheduledTaskAction -Execute $ps -Argument $arg
$trigger=New-ScheduledTaskTrigger -AtLogOn -User $who
$settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable
$principal=New-ScheduledTaskPrincipal -UserId $who -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Local-only HeavenzFire watchdog; no outbound telemetry.' | Out-Null
Start-ScheduledTask -TaskName $task
Start-Sleep -Seconds 3
$verified=Get-ScheduledTask -TaskName $task
$taskInfo=Get-ScheduledTaskInfo -TaskName $task
[pscustomobject]@{
    TaskName=$verified.TaskName
    State=$verified.State
    LastRunTime=$taskInfo.LastRunTime
    LastTaskResult=$taskInfo.LastTaskResult
    RunAs=$who
    RunLevel='Limited'
    Script=$script
    Action='New task installed without replacing existing tasks'
} | Format-List
if($verified.State -ne 'Running'){throw "New task '$task' did not reach Running state."}
