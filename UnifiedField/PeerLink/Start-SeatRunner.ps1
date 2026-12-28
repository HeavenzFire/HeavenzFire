# Visible console seat runner — runs in THIS one PowerShell window.
# Zachary sees every seat, ack, artifact. No hidden windows, no popups.
# Key: set OPENAI_API_KEY in host secret store / user env first; never paste in chat.
# Missing key => seats honestly vote 0 (unknown), never fake-complete.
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
