$ErrorActionPreference = 'Continue'
$mutex = New-Object System.Threading.Mutex($false, 'HeavenzFireMCPWatchdog')
if (-not $mutex.WaitOne(0)) { exit 0 }
$Root = 'C:\Users\rucke\HeavenzFire\e2e-light'
$Log = Join-Path $env:LOCALAPPDATA 'HeavenzFire\logs\mcp-watchdog.log'
while ($true) {
  try {
    $h = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 5
    if ($h.ok -ne $true) { throw 'unhealthy' }
  } catch {
    Add-Content $Log "$(Get-Date -Format o) recovery_start $($_.Exception.Message)"
    try {
      & (Join-Path $Root 'UnifiedField\PeerLink\Start-HeavenzFire-MCP.ps1') -EnableShell -RecoverIntegrity -RebaselineIntegrity
      Add-Content $Log "$(Get-Date -Format o) recovery_ok"
    } catch { Add-Content $Log "$(Get-Date -Format o) recovery_error $($_.Exception.Message)" }
  }
  Start-Sleep -Seconds 5
}
