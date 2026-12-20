$ErrorActionPreference = 'Stop'
$Port = 18995
$HealthUrl = "http://127.0.0.1:$Port/health"
$ExtensionOrigin = 'chrome-extension://kdibjialfkpgkikfipippbapjllenfik'

try {
  $existing = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 2
  if ($existing.ok -and $existing.service -eq 'heavenzfire-devtools-snapshot-bridge' -and $existing.extensionOrigin -eq $ExtensionOrigin) {
    Write-Output "DevTools snapshot bridge already online at $HealthUrl"
    exit 0
  }
} catch {}

$node = (Get-Command node -ErrorAction Stop).Source
$env:HF_DEVTOOLS_PORT = [string]$Port
$env:HF_DEVTOOLS_EXTENSION_ORIGIN = $ExtensionOrigin
if (-not $env:HF_DEVTOOLS_SNAPSHOT_ROOT) {
  $env:HF_DEVTOOLS_SNAPSHOT_ROOT = Join-Path $env:USERPROFILE 'HeavenzFire\144A\devtools'
}
$process = Start-Process -FilePath $node -ArgumentList 'devtools-snapshot-server.cjs' -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
$process.Id | Set-Content -LiteralPath (Join-Path $PSScriptRoot '.devtools-snapshot-server.pid') -Encoding ascii

for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Milliseconds 300
  try {
    $health = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 2
    if ($health.ok -and $health.service -eq 'heavenzfire-devtools-snapshot-bridge' -and $health.extensionOrigin -eq $ExtensionOrigin) {
      Write-Output "DevTools snapshot bridge online: $HealthUrl (PID $($process.Id))"
      exit 0
    }
  } catch {}
}
Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
throw 'DevTools snapshot bridge did not become healthy.'