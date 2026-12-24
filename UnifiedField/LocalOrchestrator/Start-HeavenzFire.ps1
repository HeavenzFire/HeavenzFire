[CmdletBinding()]
param(
    [switch]$SkipGitHubCheck,
    [switch]$SkipOllamaCheck,
    [int]$Port = 18797
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$orchestrator = Join-Path $PSScriptRoot 'orchestrator.cjs'

function Require-Command([string]$Name, [string]$InstallHint) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        throw "$Name is required. $InstallHint"
    }
}

Require-Command -Name 'node' -InstallHint 'Install Node.js 18 or later.'
$nodeVersion = (& node --version).Trim()
if ($nodeVersion -notmatch '^v(18|19|2[0-9])\.') {
    throw "Node.js 18+ is required; found $nodeVersion."
}

if (-not $SkipGitHubCheck) {
    Require-Command -Name 'gh' -InstallHint 'Install GitHub CLI from https://cli.github.com/ and run gh auth login.'
    & gh auth status
    if ($LASTEXITCODE -ne 0) {
        throw 'GitHub CLI is not authenticated. Run gh auth login, then rerun this script.'
    }
    Write-Host 'GitHub CLI authentication: verified (credentials remain in GitHub CLI).'
}

if (-not $SkipOllamaCheck) {
    $ollama = Get-Command 'ollama' -ErrorAction SilentlyContinue
    if (-not $ollama) {
        throw 'Ollama is required for local inference. Install it from https://ollama.com/ or use -SkipOllamaCheck to start the coordinator without a runtime.'
    }
    try {
        $tags = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 3
    } catch {
        throw 'Ollama is not responding on 127.0.0.1:11434. Start Ollama, then rerun this script.'
    }
    $model = if ($env:HF_LOCAL_MODEL) { $env:HF_LOCAL_MODEL } else { 'heavenzfire-runtime:latest' }
    if (-not ($tags.models | Where-Object { $_.name -eq $model -or $_.model -eq $model })) {
        Write-Warning "Model '$model' was not found in Ollama. Pull it or set HF_LOCAL_MODEL to an installed model."
    }
    Write-Host "Ollama: reachable. Selected model: $model"
}

$env:HF_ORCHESTRATOR_HOST = '127.0.0.1'
$env:HF_ORCHESTRATOR_PORT = [string]$Port
if (-not $env:HF_LOCAL_MODEL) { $env:HF_LOCAL_MODEL = 'heavenzfire-runtime:latest' }
if (-not $env:HF_OLLAMA_URL) { $env:HF_OLLAMA_URL = 'http://127.0.0.1:11434' }

Write-Host "Starting HeavenzFire local coordinator from $repoRoot"
Write-Host "Worker roles: 16; maximum concurrent role calls: 4."
Write-Host "Coordinator URL: http://127.0.0.1:$Port"
Write-Host 'Workers provide bounded analysis only; they do not receive shell, filesystem, browser, or GitHub write tools.'
Push-Location $repoRoot
try {
    & node $orchestrator
    if ($LASTEXITCODE -ne 0) { throw "Coordinator exited with code $LASTEXITCODE." }
} finally {
    Pop-Location
}
