[CmdletBinding()]
param([switch]$InstallScheduledTask,[switch]$VerifyOnly,[ValidateRange(512,8192)][int]$MinimumFreeMemoryMB=1024)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$UnifiedField=$PSScriptRoot
$RepoRoot=(Resolve-Path (Join-Path $UnifiedField '..')).Path
$PeerLink=Join-Path $UnifiedField 'PeerLink'
$McpLauncher=Join-Path $PeerLink 'Start-HeavenzFire-MCP.ps1'
$BridgeLauncher=Join-Path $PeerLink 'Start-HeavenzFire-Bridge.ps1'
$Services=@(
 @{Name='MCP';Port=18888;Url='http://127.0.0.1:18888/health';Service='heavenzfire-mcp'},
 @{Name='Orchestrator';Port=18797;Url='http://127.0.0.1:18797/health';Service='heavenzfire-local-16-agent-orchestrator'},
 @{Name='PeerLink';Port=18990;Url='http://127.0.0.1:18990/health';Service='heavenzfire-peerlink-hub'}
)
function Get-FreeMemoryMB {
 $os=Get-CimInstance Win32_OperatingSystem -ErrorAction Stop
 [math]::Floor($os.FreePhysicalMemory/1024)
}
function Get-VerifiedHealth {
 param([Parameter(Mandatory)]$Service)
 try {
  $h=Invoke-RestMethod -Uri $Service.Url -TimeoutSec 4
  if($h.ok -and $h.service -eq $Service.Service){return $h}
  throw "Port $($Service.Port) answered with an unexpected service identity."
 } catch {
  $listeners=@(Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort $Service.Port -State Listen -ErrorAction SilentlyContinue)
  if($listeners.Count -gt 0){throw "Port $($Service.Port) is listening but expected health identity did not verify; refusing replacement."}
  return $null
 }
}
function Invoke-ChildLauncher {
 param([Parameter(Mandatory)][string]$Path)
 if(-not(Test-Path -LiteralPath $Path -PathType Leaf)){throw "Required launcher missing: $Path"}
 $free=Get-FreeMemoryMB
 if($free -lt $MinimumFreeMemoryMB){throw "RAM gate closed: $($free)MB free; $($MinimumFreeMemoryMB)MB required."}
 $pwsh=(Get-Command powershell.exe -ErrorAction Stop).Source
 $child=Start-Process -FilePath $pwsh -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',('"' + $Path + '"')) -WorkingDirectory $RepoRoot -PassThru -Wait -WindowStyle Hidden
 if($child.ExitCode -ne 0){throw "Launcher failed with exit code $($child.ExitCode): $Path"}
}
function Install-LogonTasks {
 $scriptPath=Join-Path $UnifiedField 'Start-HeavenzFire-LocalStack.ps1'
 $pwsh=(Get-Command powershell.exe -ErrorAction Stop).Source
 $action=New-ScheduledTaskAction -Execute $pwsh -Argument ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $scriptPath + '"')
 $updated=@()
 foreach($name in @('HeavenzFire-MCP-Permanent','HeavenzFirePeerLinkSupervisor')){
  $task=Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
  if($task){
   Set-ScheduledTask -TaskName $name -Action $action | Out-Null
   $updated += $name
  }
 }
 if($updated.Count -eq 0){
  $name='HeavenzFire-LocalStack-Launcher'
  $task=Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
  if($task){throw "Task $name already exists; refusing to overwrite unknown action."}
  $trigger=New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
  $settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
  $principal=New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Loopback-only idempotent HeavenzFire MCP, orchestrator and PeerLink startup.' | Out-Null
  $updated += $name
 }
 return ($updated -join ',')
}
$lockPath=Join-Path $env:LOCALAPPDATA 'HeavenzFire\state\localstack-launcher.lock'
New-Item -ItemType Directory -Path (Split-Path $lockPath) -Force | Out-Null
try{$lock=[IO.File]::Open($lockPath,[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)}
catch{Write-Output 'LAUNCHER_RESULT=SKIP_CONCURRENT_INSTANCE';exit 0}
try{
 $ramBefore=Get-FreeMemoryMB
 if($InstallScheduledTask){$taskResult=Install-LogonTasks;Write-Output "SCHEDULED_TASK_ACTIONS_UPDATED=$taskResult"}
 $health=@{}
 foreach($s in $Services){$health[$s.Name]=Get-VerifiedHealth -Service $s}
 if($VerifyOnly){
  foreach($s in $Services){$h=$health[$s.Name];if(-not $h){throw "$($s.Name) is not healthy; VerifyOnly will not start services."};$ls=@(Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort $s.Port -State Listen -ErrorAction SilentlyContinue);if(-not $ls.Count){throw "$($s.Name) has no loopback listener."};$owner=[int]$ls[0].OwningProcess; $reportedPid=if($h.PSObject.Properties.Name -contains 'pid'){$h.pid}else{$owner}; Write-Output ("SERVICE={0} PID={1} PORT={2} OWNER_PID={3} HOST=127.0.0.1 HEALTH=PASS" -f $s.Name,$reportedPid,$s.Port,$owner)}
  Write-Output "RAM_BEFORE_MB=$ramBefore RAM_AFTER_MB=$(Get-FreeMemoryMB) STARTED=0"
  exit 0
 }
 if(-not $health.MCP){Invoke-ChildLauncher -Path $McpLauncher;$health.MCP=Get-VerifiedHealth -Service $Services[0];if(-not $health.MCP){throw 'MCP did not become healthy.'}}
 $orchestratorUp=[bool]$health.Orchestrator;$peerLinkUp=[bool]$health.PeerLink
 if(-not $orchestratorUp -and -not $peerLinkUp){Invoke-ChildLauncher -Path $BridgeLauncher;$health.Orchestrator=Get-VerifiedHealth -Service $Services[1];$health.PeerLink=Get-VerifiedHealth -Service $Services[2]}
 elseif($orchestratorUp -xor $peerLinkUp){throw 'Orchestrator/PeerLink are partially available; refusing to kill, restart, or replace either service.'}
 if(-not $health.Orchestrator -or -not $health.PeerLink){throw 'Orchestrator and PeerLink did not both pass health checks.'}
 foreach($s in $Services){$h=Get-VerifiedHealth -Service $s;if(-not $h){throw "$($s.Name) final health verification failed."};$ls=@(Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort $s.Port -State Listen -ErrorAction SilentlyContinue);if(-not $ls.Count){throw "$($s.Name) has no loopback listener."};$owner=[int]$ls[0].OwningProcess; $reportedPid=if($h.PSObject.Properties.Name -contains 'pid'){$h.pid}else{$owner}; Write-Output ("SERVICE={0} PID={1} PORT={2} OWNER_PID={3} HOST=127.0.0.1 HEALTH=PASS" -f $s.Name,$reportedPid,$s.Port,$owner)}
 Write-Output "RAM_BEFORE_MB=$ramBefore RAM_AFTER_MB=$(Get-FreeMemoryMB)"
 Write-Output 'LAUNCHER_RESULT=PASS'
}finally{$lock.Dispose()}
