$ErrorActionPreference = 'Continue'
$mutex = New-Object System.Threading.Mutex($false, 'HeavenzFireMCPWatchdog')
if (-not $mutex.WaitOne(0)) { exit 0 }
$Launcher = Join-Path $PSScriptRoot 'Start-HeavenzFire-MCP.ps1'
$Log = Join-Path $env:LOCALAPPDATA 'HeavenzFire\logs\mcp-watchdog.log'
while ($true) {
  try {
    $h = Invoke-RestMethod 'http://127.0.0.1:18888/health' -TimeoutSec 5
    if ($h.ok -ne $true) { throw 'unhealthy' }
  } catch {
    Add-Content $Log "$(Get-Date -Format o) recovery_start $($_.Exception.Message)"
    try {
      & $Launcher
      Add-Content $Log "$(Get-Date -Format o) recovery_ok"
    } catch { Add-Content $Log "$(Get-Date -Format o) recovery_error $($_.Exception.Message)" }
  }
  Start-Sleep -Seconds 5
}
