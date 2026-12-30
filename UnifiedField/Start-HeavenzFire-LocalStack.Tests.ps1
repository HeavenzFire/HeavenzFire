param()
$ErrorActionPreference='Stop'
$scriptPath=Join-Path $PSScriptRoot 'Start-HeavenzFire-LocalStack.ps1'
$source=Get-Content -LiteralPath $scriptPath -Raw
$tokens=$null;$parseErrors=$null
[void][System.Management.Automation.Language.Parser]::ParseFile($scriptPath,[ref]$tokens,[ref]$parseErrors)
$checks=@(
 @{Name='PowerShell parser clean';Pass=($parseErrors.Count -eq 0)},
 @{Name='All three required ports declared';Pass=(@(18888,18797,18990 | Where-Object {$source.Contains([string]$_)}).Count -eq 3)},
 @{Name='Loopback-only health URLs';Pass=($source.Contains('http://127.0.0.1:18888/health') -and $source.Contains('http://127.0.0.1:18797/health') -and $source.Contains('http://127.0.0.1:18990/health'))},
 @{Name='RAM gate precedes child startup';Pass=($source.Contains('$free -lt $MinimumFreeMemoryMB') -and $source.Contains('Get-FreeMemoryMB'))},
 @{Name='Existing services require health identity';Pass=$source.Contains('expected health identity did not verify')},
 @{Name='Partial bridge state fails closed';Pass=$source.Contains('Orchestrator/PeerLink are partially available')},
 @{Name='No process termination';Pass=(-not $source.Contains('Stop-Process'))},
 @{Name='No public tunnel';Pass=(-not $source.Contains('ExposeTunnel'))},
 @{Name='No privileged shell enablement';Pass=(-not $source.Contains('EnableShell'))},
 @{Name='Logon tasks point to unified launcher';Pass=($source.Contains('HeavenzFire-MCP-Permanent') -and $source.Contains('HeavenzFirePeerLinkSupervisor') -and $source.Contains('Set-ScheduledTask'))},
 @{Name='Concurrent launches serialized';Pass=$source.Contains('FileShare]::None')},
 @{Name='Verify-only mode does not start services';Pass=($source.Contains('[switch]$VerifyOnly') -and $source.Contains('VerifyOnly will not start services'))},
 @{Name='Scheduled tasks use bounded retry settings';Pass=($source.Contains('-RestartCount 3') -and $source.Contains('-ExecutionTimeLimit (New-TimeSpan -Minutes 5)'))}
)
$failed=@($checks|Where-Object{-not $_.Pass})
foreach($c in $checks){Write-Output ("{0} {1}" -f $(if($c.Pass){'PASS'}else{'FAIL'}),$c.Name)}
Write-Output ("TESTS={0} PASSED={1} FAILED={2}" -f $checks.Count,($checks.Count-$failed.Count),$failed.Count)
if($failed.Count){exit 1}
