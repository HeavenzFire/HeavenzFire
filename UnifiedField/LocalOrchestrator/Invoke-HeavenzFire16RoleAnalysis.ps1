#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string]$Goal
)

$ErrorActionPreference = 'Stop'
$PoolPath = Join-Path $PSScriptRoot 'model-pool.json'
$ManifestPath = Join-Path $PSScriptRoot 'agent-manifest.json'
$QuantumLab = Join-Path (Split-Path $PSScriptRoot -Parent) 'QuantumLab'
$EnginePath = Join-Path $QuantumLab 'sixteen-role-orchestrator.cjs'

foreach ($path in @($PoolPath, $ManifestPath, $EnginePath)) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "Required Unified Field component missing: $path"
    }
}

$Pool = Get-Content -LiteralPath $PoolPath -Raw | ConvertFrom-Json
$Manifest = Get-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json
if ($Pool.schemaVersion -ne 1 -or $Pool.resourcePolicy.oneLoadedModelAtATime -ne $true) {
    throw 'Model pool schema or one-loaded-model policy is invalid.'
}
if ($Pool.resourcePolicy.maxParallel -ne 1) {
    throw 'This Windows profile requires maxParallel=1 for the current RAM budget.'
}
if (@($Manifest.agents).Count -ne 16) {
    throw 'The canonical manifest must contain exactly sixteen roles.'
}

# The live production path is llama.cpp's OpenAI-compatible API, not Ollama.
$Gateway = [string]$Pool.gateway.baseUrl
if ([string]::IsNullOrWhiteSpace($Gateway)) { $Gateway = [string]$Pool.gateway.upstream }
if ([string]::IsNullOrWhiteSpace($Gateway)) { throw 'No local inference gateway is configured.' }
$ModelsResponse = Invoke-RestMethod -Uri ($Gateway.TrimEnd('/') + '/v1/models') -Method Get
$Available = @($ModelsResponse.data | ForEach-Object { [string]$_.id })
$ActiveModel = [string]$Pool.gateway.activeModel
if ([string]::IsNullOrWhiteSpace($ActiveModel) -or $Available -notcontains $ActiveModel) {
    throw "Configured active model is not exposed by the live llama.cpp gateway: $ActiveModel"
}

# One physical model is currently loaded. Route all logical roles to that verified model.
$RoleModels = @{}
foreach ($Agent in $Manifest.agents) { $RoleModels[[string]$Agent.id] = $ActiveModel }

$Node = (Get-Command node.exe -ErrorAction Stop).Source
$Saved = @{
    HF_UNIFIED_FIELD_INFERENCE_URL = $env:HF_UNIFIED_FIELD_INFERENCE_URL
    HF_UNIFIED_FIELD_MODEL = $env:HF_UNIFIED_FIELD_MODEL
    HF_UNIFIED_FIELD_ROLE_MODELS = $env:HF_UNIFIED_FIELD_ROLE_MODELS
    HF_UNIFIED_FIELD_MAX_PARALLEL = $env:HF_UNIFIED_FIELD_MAX_PARALLEL
    HF_UNIFIED_FIELD_MAX_TOKENS = $env:HF_UNIFIED_FIELD_MAX_TOKENS
    HF_UNIFIED_FIELD_TIMEOUT_MS = $env:HF_UNIFIED_FIELD_TIMEOUT_MS
}

try {
    $env:HF_UNIFIED_FIELD_INFERENCE_URL = $Gateway
    $env:HF_UNIFIED_FIELD_MODEL = $ActiveModel
    $env:HF_UNIFIED_FIELD_ROLE_MODELS = $RoleModels | ConvertTo-Json -Compress -Depth 5
    $env:HF_UNIFIED_FIELD_MAX_PARALLEL = '1'
    $env:HF_UNIFIED_FIELD_MAX_TOKENS = [string]$Pool.resourcePolicy.maxTokens
    $env:HF_UNIFIED_FIELD_TIMEOUT_MS = '0'

    Write-Output 'HEAVENZFIRE_16_ROLE_DAG=STARTING'
    Write-Output 'INFERENCE_PROVIDER=LLAMA_CPP_OPENAI_COMPATIBLE'
    Write-Output ('ACTIVE_MODEL=' + $ActiveModel)
    Write-Output 'ROLE_ROUTING=ALL_16_TO_VERIFIED_ACTIVE_MODEL'
    Write-Output 'MAX_PARALLEL=1'
    Write-Output 'INFERENCE_TIMEOUT=DISABLED'
    & $Node $EnginePath $Goal --endpoint=$Gateway --model=$ActiveModel --max-parallel=1 --max-tokens=$($Pool.resourcePolicy.maxTokens) --timeout-ms=0
    $RunExitCode = $LASTEXITCODE
    if ($RunExitCode -ne 0) {
        throw "Sixteen-role DAG returned exit code $RunExitCode. Review its run report before retrying."
    }
}
finally {
    foreach ($name in $Saved.Keys) {
        if ($null -eq $Saved[$name]) {
            Remove-Item -Path ('Env:' + $name) -ErrorAction SilentlyContinue
        }
        else {
            Set-Item -Path ('Env:' + $name) -Value $Saved[$name]
        }
    }
}
