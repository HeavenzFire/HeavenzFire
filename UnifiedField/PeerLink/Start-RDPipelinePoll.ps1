# Light local poll/display only. Intensive work stays on GitHub cloud.
# Visible in Zachary's one PowerShell window. No hidden spawns.
param([int]$IntervalSeconds = 300, [switch]$Once)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
do {
  node UnifiedField\PeerLink\rd-pipeline.cjs --local-poll --out .rd-pipeline
  Write-Host "ack written: .rd-pipeline\local-ack.json  $(Get-Date -Format o)"
  if ($Once) { break }
  Start-Sleep -Seconds $IntervalSeconds
} while ($true)
