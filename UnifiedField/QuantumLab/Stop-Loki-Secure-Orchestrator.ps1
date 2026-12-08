$ErrorActionPreference = 'Stop'
$data = 'C:\Users\rucke\HeavenzFire\UnifiedField\HeavenzFire\UnifiedField\QuantumLab\data\loki-secure-orchestrator'
$statePath = Join-Path $data 'service-state.json'
if (-not (Test-Path -LiteralPath $statePath)) { Write-Output 'No secure orchestrator state file; nothing stopped.'; exit 0 }
$state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
$proc = Get-CimInstance Win32_Process -Filter ("ProcessId = " + [int]$state.pid) -ErrorAction SilentlyContinue
if ($proc -and $proc.Name -eq 'node.exe' -and $proc.CommandLine -like '*loki-secure-orchestrator.cjs*') {
  Stop-Process -Id ([int]$state.pid) -Force
  $state.status = 'stopped'
  $state | Add-Member -NotePropertyName stoppedAt -NotePropertyValue ((Get-Date).ToUniversalTime().ToString('o')) -Force
  $state | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $statePath -Encoding utf8
  Write-Output 'Secure orchestrator stopped. DPAPI secrets and task ledger preserved.'
} else {
  throw 'Recorded PID no longer maps to the expected secure orchestrator process; refusing to stop an unrelated process.'
}
