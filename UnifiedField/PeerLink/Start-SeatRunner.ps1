# Visible console seat runner — runs in THIS one PowerShell window.
# Zachary sees every seat, ack, artifact. No hidden windows, no popups.
# Backend: existing Inference Fabric http://127.0.0.1:11820/v1 (loopback,
# model heavenzfire-unified). No provider key needed; nothing to revoke.
param(
  [int]$Seats = 48,
  [string]$Enqueue = "",
  [switch]$Continuous,
  [switch]$MeasureLocal
)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
if ($MeasureLocal) { node seat-runner.cjs --measure --local --seats $Seats; exit $LASTEXITCODE }
$argsList = @("seat-runner.cjs", "--seats", "$Seats", "--watch")
if ($Enqueue) { $argsList += @("--enqueue", $Enqueue) }
if ($Continuous) { $argsList += "--continuous" }
node @argsList
