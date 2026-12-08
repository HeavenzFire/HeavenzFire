$ErrorActionPreference = 'Stop'
$root = 'C:\Users\rucke\HeavenzFire\UnifiedField\HeavenzFire\UnifiedField\QuantumLab'
$data = Join-Path $root 'data\loki-staging'
New-Item -ItemType Directory -Path $data -Force | Out-Null
$ports = @(18802,18803,18804)
$occupied = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $ports -contains $_.LocalPort }
if ($occupied) { throw ('LOKI staging port already in use: ' + (($occupied | Select-Object -ExpandProperty LocalPort -Unique) -join ', ')) }
$started = [System.Collections.Generic.List[System.Diagnostics.Process]]::new()
$originalUserProfile = $env:USERPROFILE
$env:USERPROFILE = Join-Path $originalUserProfile 'HeavenzFire\UnifiedField'
$bytes = New-Object byte[] 48
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$rng.Dispose()
$token = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
$env:HF_UNIFIED_FIELD_TASK_PORT = '18804'
$env:HF_UNIFIED_FIELD_INBOX_FILE = Join-Path $data 'inbox.jsonl'
$env:HEAVENZFIRE_MESH_PORT = '18803'
$env:HEAVENZFIRE_MESH_RUNTIME = 'http://127.0.0.1:11801'
$env:HEAVENZFIRE_MESH_BEARER_TOKEN = $token
$env:HEAVENZFIRE_MESH_JOURNAL = Join-Path $data 'mesh.jsonl'
$env:HF_DASHBOARD_PORT = '18802'
$env:HF_MESH_BRIDGE_URL = 'http://127.0.0.1:18803'
$env:HF_TASK_INBOX_URL = 'http://127.0.0.1:18804'
$env:HF_APPROVAL_LEDGER_PATH = Join-Path $data 'approval.jsonl'
try {
  $entries = @(
    @{ File = (Join-Path $root 'abundance-engine-launch\UnifiedField\FieldCore\task-inbox-server.cjs'); Port = 18804 },
    @{ File = (Join-Path $root 'heavenzfire-mesh-bridge.cjs'); Port = 18803 },
    @{ File = (Join-Path $root 'UnifiedField-Dashboard-Server.cjs'); Port = 18802 }
  )
  foreach ($entry in $entries) {
    $proc = Start-Process -FilePath 'node.exe' -ArgumentList @($entry.File) -PassThru -WindowStyle Hidden
    $started.Add($proc)
    $ready = $false
    for ($i = 0; $i -lt 40; $i++) {
      Start-Sleep -Milliseconds 150
      if ($proc.HasExited) { throw "LOKI staging process exited: $($entry.File)" }
      try {
        $health = Invoke-RestMethod -Uri ("http://127.0.0.1:" + $entry.Port + "/health") -TimeoutSec 2
        if ($health.ok -eq $true) { $ready = $true; break }
      } catch {}
    }
    if (-not $ready) { throw "LOKI staging health check failed on port $($entry.Port)" }
  }
  $loki = Invoke-RestMethod -Uri 'http://127.0.0.1:18802/api/loki/profile' -TimeoutSec 3
  if ($loki.ok -ne $true -or $loki.profile.codename -ne 'LOKI' -or $loki.status -ne 'registered_idle_not_executing') {
    throw 'LOKI profile endpoint did not report the expected registered/idle state'
  }
  $state = [ordered]@{
    startedAt = (Get-Date).ToUniversalTime().ToString('o')
    dashboard = 'http://127.0.0.1:18802/'
    meshBridge = 'http://127.0.0.1:18803/'
    taskInbox = 'http://127.0.0.1:18804/'
    processIds = @($started | ForEach-Object { $_.Id })
    dataDirectory = $data
    status = 'healthy_staging'
  }
  $state | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $data 'staging-state.json') -Encoding utf8
  Write-Output 'LOKI_STAGING=HEALTHY'
  Write-Output 'Dashboard: http://127.0.0.1:18802/'
  Write-Output 'LOKI profile: registered, idle; no model run was started.'
  Write-Output ('Process IDs: ' + (($started | ForEach-Object { $_.Id }) -join ', '))
  Write-Output ('Persistent staging data: ' + $data)
}
catch {
  foreach ($proc in $started) { try { if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction Stop } } catch {} }
  throw
}
finally {
  foreach ($name in @('HF_UNIFIED_FIELD_TASK_PORT','HF_UNIFIED_FIELD_INBOX_FILE','HEAVENZFIRE_MESH_PORT','HEAVENZFIRE_MESH_RUNTIME','HEAVENZFIRE_MESH_BEARER_TOKEN','HEAVENZFIRE_MESH_JOURNAL','HF_DASHBOARD_PORT','HF_MESH_BRIDGE_URL','HF_TASK_INBOX_URL','HF_APPROVAL_LEDGER_PATH')) {
    Remove-Item -Path ("Env:" + $name) -ErrorAction SilentlyContinue
  }
  $env:USERPROFILE = $originalUserProfile
}
