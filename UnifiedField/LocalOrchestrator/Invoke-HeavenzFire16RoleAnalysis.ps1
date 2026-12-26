#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string]$Goal,
    [string]$RuntimeEvidenceJson = '',
    [ValidateRange(0.5, 8.0)]
    [double]$MinimumFreeMemoryGiB = 1.5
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
$osMemory = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop
$freeMemoryGiB = [math]::Round($osMemory.FreePhysicalMemory / 1MB, 2)
if ($freeMemoryGiB -lt $MinimumFreeMemoryGiB) {
    throw "Insufficient free RAM for local model inference: $freeMemoryGiB GiB available; $MinimumFreeMemoryGiB GiB required. Close other applications or reduce the model workload before retrying."
}
if ($Pool.schemaVersion -ne 1 -or $Pool.resourcePolicy.oneLoadedModelAtATime -ne $true) {
    throw 'Model pool schema or one-loaded-model policy is invalid.'
}
if ($Pool.resourcePolicy.maxParallel -ne 1) {
    throw 'This Windows profile requires maxParallel=1 for the current RAM budget.'
}
if (@($Manifest.agents).Count -ne 16) {
    throw 'The canonical manifest must contain exactly sixteen roles.'
}

# Use the native loopback Ollama chat API and the verified per-role model pool.
$Gateway = 'http://127.0.0.1:11434'
$ModelsResponse = Invoke-RestMethod -Uri ($Gateway + '/api/tags') -Method Get
$Available = @($ModelsResponse.models | ForEach-Object { [string]$_.name })
$ActiveModel = [string]($Pool.models | Where-Object {
    $_.status -eq 'endpoint_response_observed' -and $Available -contains [string]$_.id
} | Select-Object -First 1 -ExpandProperty id)
if ([string]::IsNullOrWhiteSpace($ActiveModel)) {
    throw 'No model marked endpoint_response_observed is currently available from local Ollama.'
}

# Validate and preserve the canonical per-role model assignments; never silently route to a missing model.
$RoleModels = @{}
foreach ($Agent in $Manifest.agents) {
    $assignment = $Pool.roleAssignments.PSObject.Properties | Where-Object { $_.Name -eq [string]$Agent.id } | Select-Object -First 1
    $assignedModel = if ($assignment) { [string]$assignment.Value } else { '' }
    if ([string]::IsNullOrWhiteSpace($assignedModel) -or $Available -notcontains $assignedModel) {
        throw "Role model is missing or unavailable for $($Agent.id): $assignedModel"
    }
    $RoleModels[[string]$Agent.id] = $assignedModel
}

$Node = (Get-Command node.exe -ErrorAction Stop).Source
$Saved = @{
    HF_UNIFIED_FIELD_INFERENCE_URL = $env:HF_UNIFIED_FIELD_INFERENCE_URL
    HF_UNIFIED_FIELD_MODEL = $env:HF_UNIFIED_FIELD_MODEL
    HF_UNIFIED_FIELD_ROLE_MODELS = $env:HF_UNIFIED_FIELD_ROLE_MODELS
    HF_UNIFIED_FIELD_MAX_PARALLEL = $env:HF_UNIFIED_FIELD_MAX_PARALLEL
    HF_UNIFIED_FIELD_MAX_TOKENS = $env:HF_UNIFIED_FIELD_MAX_TOKENS
    HF_UNIFIED_FIELD_TIMEOUT_MS = $env:HF_UNIFIED_FIELD_TIMEOUT_MS
    HF_UNIFIED_FIELD_RUNTIME_EVIDENCE = $env:HF_UNIFIED_FIELD_RUNTIME_EVIDENCE
}

try {
    $env:HF_UNIFIED_FIELD_INFERENCE_URL = $Gateway
    $env:HF_UNIFIED_FIELD_MODEL = $ActiveModel
    $env:HF_UNIFIED_FIELD_ROLE_MODELS = $RoleModels | ConvertTo-Json -Compress -Depth 5
    $env:HF_UNIFIED_FIELD_MAX_PARALLEL = '1'
    $env:HF_UNIFIED_FIELD_MAX_TOKENS = [string]$Pool.resourcePolicy.maxTokens
    $env:HF_UNIFIED_FIELD_TIMEOUT_MS = '90000'
    if (-not [string]::IsNullOrWhiteSpace($RuntimeEvidenceJson)) {
        $parsedEvidence = ConvertFrom-Json -InputObject $RuntimeEvidenceJson
        if ($parsedEvidence -isnot [System.Array] -or $parsedEvidence.Count -gt 8) { throw 'RuntimeEvidenceJson must be an array of at most eight evidence records.' }
        $env:HF_UNIFIED_FIELD_RUNTIME_EVIDENCE = $RuntimeEvidenceJson
    } else {
        $env:HF_UNIFIED_FIELD_RUNTIME_EVIDENCE = ''
    }

    Write-Output 'HEAVENZFIRE_16_ROLE_DAG=STARTING'
    Write-Output 'INFERENCE_PROVIDER=OLLAMA_NATIVE_CHAT'
    Write-Output ('ACTIVE_MODEL=' + $ActiveModel)
    Write-Output 'ROLE_ROUTING=VERIFIED_PER_ROLE_MODEL_POOL'
    Write-Output 'MAX_PARALLEL=1'
    Write-Output 'INFERENCE_TIMEOUT_MS=90000'
    Write-Output ('RUNTIME_EVIDENCE_RECORDS=' + $(if ($parsedEvidence) { $parsedEvidence.Count } else { 0 }))
    Write-Output ('FREE_MEMORY_GIB=' + $freeMemoryGiB)
    Write-Output ('MINIMUM_FREE_MEMORY_GIB=' + $MinimumFreeMemoryGiB)
    & $Node $EnginePath $Goal --endpoint=$Gateway --model=$ActiveModel --max-parallel=1 --max-tokens=$($Pool.resourcePolicy.maxTokens) --timeout-ms=90000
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
