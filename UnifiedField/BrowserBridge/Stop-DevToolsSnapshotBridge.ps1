$pidFile = Join-Path $PSScriptRoot '.devtools-snapshot-server.pid'
if (Test-Path $pidFile) {
  $serverPid = [int](Get-Content -LiteralPath $pidFile -Raw).Trim()
  $process = Get-CimInstance Win32_Process -Filter "ProcessId=$serverPid" -ErrorAction SilentlyContinue
  if ($process -and $process.CommandLine -match 'devtools-snapshot-server\.cjs') {
    Stop-Process -Id $serverPid -Force -ErrorAction SilentlyContinue
    Write-Output "Stopped DevTools snapshot bridge PID $serverPid."
  } elseif ($process) {
    Write-Warning "PID $serverPid no longer identifies the DevTools snapshot bridge; not stopping it."
  }
  Remove-Item -LiteralPath $pidFile -Force
} else {
  Write-Output 'No DevTools snapshot bridge PID file was found.'
}