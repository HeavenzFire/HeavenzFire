[CmdletBinding()]
param([int]$MinimumFreeRamMiB = 1536,[switch]$SkipAvatar)
$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$localAppData = if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { Join-Path $env:USERPROFILE 'AppData\Local' }
$logRoot = Join-Path $localAppData 'HeavenzFire\StackRuntime\logs'
New-Item -ItemType Directory -Force -Path $logRoot | Out-Null
$node = (Get-Command node.exe -ErrorAction Stop).Source
function Get-FreeRamMiB { $os=Get-CimInstance Win32_OperatingSystem -ErrorAction Stop; return [int][Math]::Floor(([double]$os.FreePhysicalMemory * 1KB) / 1MB) }
function Get-Listener([int]$Port) { return Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1 }
function Wait-Health([string]$Url,[string]$ExpectedService,[int]$TimeoutSeconds=25) {
  $deadline=[DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
  do { try { $r=Invoke-RestMethod -Uri $Url -TimeoutSec 2; if($r.ok -eq $true -and $r.service -eq $ExpectedService){return $r} } catch {}; Start-Sleep -Milliseconds 500 } while([DateTime]::UtcNow -lt $deadline)
  throw ('health_verification_failed:'+$ExpectedService)
}
function Start-AvatarBody {
  $port=8799; $existing=Get-Listener $port
  if($existing){$null=Wait-Health 'http://127.0.0.1:8799/health' 'heavenzfire-avatar-body' 3; return [int]$existing.OwningProcess}
  $entry=Join-Path $repoRoot 'UnifiedField\AvatarBody\avatar-body-server.cjs'
  if(-not(Test-Path -LiteralPath $entry)){throw 'avatar_body_entrypoint_missing'}
  $out=Join-Path $logRoot 'avatar-body.stdout.log'; $err=Join-Path $logRoot 'avatar-body.stderr.log'
  $process=Start-Process -FilePath $node -ArgumentList @($entry) -WorkingDirectory $repoRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
  $health=Wait-Health 'http://127.0.0.1:8799/health' 'heavenzfire-avatar-body' 20
  $listener=Get-Listener $port
  if(-not $listener -or [int]$listener.OwningProcess -ne $process.Id){throw 'avatar_body_listener_owner_mismatch'}
  return [int]$process.Id
}
$freeRamMiB=Get-FreeRamMiB
if($MinimumFreeRamMiB -lt 1536){throw 'minimum_ram_policy_cannot_be_lowered_below_1536_mib'}
if($freeRamMiB -lt $MinimumFreeRamMiB){[pscustomobject]@{status='FAIL_CLOSED_RAM_GATE';freeRamMiB=$freeRamMiB;requiredFreeRamMiB=$MinimumFreeRamMiB;started=@();reason='FREE_RAM_BELOW_REQUIRED_THRESHOLD'}|ConvertTo-Json -Compress; exit 23}
$mcpLauncher=Join-Path $repoRoot 'UnifiedField\PeerLink\Start-HeavenzFire-MCP.ps1'; $canopyLauncher=Join-Path $repoRoot 'services\canopy-supervisor\start-canopy-stack.ps1'
if(-not(Test-Path $mcpLauncher) -or -not(Test-Path $canopyLauncher)){throw 'required_stack_launcher_missing'}
& $mcpLauncher
$mcp=Wait-Health 'http://127.0.0.1:18888/health' 'heavenzfire-mcp' 10
& $canopyLauncher
$peer=Wait-Health 'http://127.0.0.1:18990/health' 'heavenzfire-peerlink-hub' 10
$orchestrator=Wait-Health 'http://127.0.0.1:18797/health' 'heavenzfire-local-16-agent-orchestrator' 10
$avatarPid=$null; $avatar=$null
if(-not $SkipAvatar){$avatarPid=Start-AvatarBody; $avatar=Wait-Health 'http://127.0.0.1:8799/health' 'heavenzfire-avatar-body' 5}
[pscustomobject]@{status='STARTED_AND_HEALTH_VERIFIED';branch=(git -C $repoRoot branch --show-current);freeRamMiBAtAdmission=$freeRamMiB;requiredFreeRamMiB=$MinimumFreeRamMiB;concurrency=1;services=[pscustomobject]@{mcp=[pscustomobject]@{port=18888;pid=$mcp.pid;state='UP';shellEnabled=$mcp.shellEnabled};peerLink=[pscustomobject]@{port=18990;pid=$peer.pid;state='UP'};orchestrator=[pscustomobject]@{port=18797;pid=$orchestrator.pid;state='UP'};avatarBody=if($avatar){[pscustomobject]@{port=8799;pid=$avatarPid;state='UP';mode=$avatar.mode;agentCount=$avatar.agentCount;physicalActuationEnabled=$avatar.physicalActuationEnabled}}else{$null}};telemetry='DISABLED_BY_LOCAL_COMPONENT_POLICY';rebootSurvival='NOT_PROVEN_BY_LAUNCH; verify after actual reboot'}|ConvertTo-Json -Depth 6 -Compress
