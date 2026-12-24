[CmdletBinding()]
param(
    [switch]$SkipOllamaCheck,
    [ValidateRange(1024, 65535)]
    [int]$Port = 18797
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Orchestrator = Join-Path $PSScriptRoot 'orchestrator.cjs'
$Node = Get-Command node -ErrorAction SilentlyContinue
if (-not $Node) { throw 'Node.js 18 or later is required.' }
$NodeVersion = (& $Node.Source --version | Select-Object -First 1).Trim()
if ($NodeVersion -notmatch '^v(\d+)\.') { throw "Unable to parse Node.js version: $NodeVersion" }
if ([int]$Matches[1] -lt 18) { throw "Node.js 18 or later is required; found $NodeVersion." }
if (-not (Test-Path -LiteralPath $Orchestrator -PathType Leaf)) { throw "Orchestrator entrypoint is missing: $Orchestrator" }

if (-not $SkipOllamaCheck) {
    if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) {
        throw 'Ollama is required for local inference. Install it separately or use -SkipOllamaCheck for a coordinator-only startup.'
    }
    try {
        $Tags = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 3
    } catch {
        throw 'Ollama is not responding on 127.0.0.1:11434. Start the local service or use -SkipOllamaCheck.'
    }
    $Model = if ($env:HF_LOCAL_MODEL) { $env:HF_LOCAL_MODEL } else { 'heavenzfire-runtime:latest' }
    if (-not ($Tags.models | Where-Object { $_.name -eq $Model -or $_.model -eq $Model })) {
        Write-Warning "Model '$Model' is not installed in the local Ollama instance. Set HF_LOCAL_MODEL to an installed model; this launcher will not download one."
    }
    Write-Host "Local Ollama endpoint verified. Selected model: $Model"
}

$env:HF_ORCHESTRATOR_HOST = '127.0.0.1'
$env:HF_ORCHESTRATOR_PORT = [string]$Port
if (-not $env:HF_LOCAL_MODEL) { $env:HF_LOCAL_MODEL = 'heavenzfire-runtime:latest' }
if (-not $env:HF_OLLAMA_URL) { $env:HF_OLLAMA_URL = 'http://127.0.0.1:11434' }

Write-Host "Starting the local HeavenzFire coordinator from $RepoRoot"
Write-Host 'Worker roles are logical specialist calls, not separate model processes.'
Write-Host 'The coordinator remains on 127.0.0.1. This launcher does not contact GitHub or read GitHub CLI credentials.'
Push-Location $RepoRoot
try {
    & $Node.Source $Orchestrator
    if ($LASTEXITCODE -ne 0) { throw "Coordinator exited with code $LASTEXITCODE." }
} finally {
    Pop-Location
}
