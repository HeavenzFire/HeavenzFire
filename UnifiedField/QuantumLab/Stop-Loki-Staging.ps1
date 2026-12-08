$ErrorActionPreference = 'Stop'
$root = 'C:\Users\rucke\HeavenzFire\UnifiedField\HeavenzFire\UnifiedField\QuantumLab'
$data = Join-Path $root 'data\loki-staging'
$statePath = Join-Path $data 'staging-state.json'
if (-not (Test-Path -LiteralPath $statePath)) { throw 'LOKI staging state file not found; no processes were stopped.' }
$state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
$expected = @(
  (Join-Path $root 'abundance-engine-launch\UnifiedField\FieldCore\task-inbox-server.cjs'),
  (Join-Path $root 'heavenzfire-mesh-bridge.cjs'),
  (Join-Path $root 'UnifiedField-Dashboard-Server.cjs')
)
$stopped = @()
foreach ($id in $state.processIds) {
  $proc = Get-CimInstance Win32_Process -Filter ("ProcessId=" + [int]$id) -ErrorAction SilentlyContinue
  if (-not $proc) { continue }
  $matches = $proc.Name -eq 'node.exe' -and @($expected | Where-Object { $proc.CommandLine.Contains($_) }).Count -gt 0
  if ($matches) {
    Stop-Process -Id ([int]$id) -Force
    $stopped += [int]$id
  } else {
    Write-Warning ("Skipped PID " + $id + " because it no longer matches the recorded LOKI staging command.")
  }
}
Start-Sleep -Milliseconds 500
$state | Add-Member -NotePropertyName stoppedAt -NotePropertyValue ((Get-Date).ToUniversalTime().ToString('o')) -Force
$state.status = 'stopped_data_preserved'
$state | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $statePath -Encoding utf8
Write-Output ('LOKI_STAGING_STOPPED=' + ($stopped -join ','))
Write-Output ('Persistent data preserved: ' + $data)
