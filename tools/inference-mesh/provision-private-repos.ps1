[CmdletBinding()]
param(
    [string]$Owner = 'HeavenzFire'
)

$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$manifestPath = Join-Path $root 'UnifiedField\InferenceMesh\private-repo-provisioning.json'
$catalogPath = Join-Path $root 'UnifiedField\InferenceMesh\catalog.json'
foreach ($path in @($manifestPath, $catalogPath)) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "Required InferenceMesh file not found: $path"
    }
}
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$catalog = Get-Content -LiteralPath $catalogPath -Raw | ConvertFrom-Json
if ($manifest.owner -ne $Owner) {
    throw "Canonical manifest owner must match requested owner $Owner."
}

$targets = @($manifest.repositories | Where-Object { $_.status -eq 'not-created' })
$expected = @(
    'heavenzfire-inference-whisper',
    'heavenzfire-inference-embeddings',
    'heavenzfire-inference-ollama',
    'heavenzfire-inference-llama-cpp',
    'heavenzfire-inference-openai-compat',
    'heavenzfire-brain-samples-gpt',
    'heavenzfire-brain-samples-gemini',
    'heavenzfire-brain-samples-muse'
) | Sort-Object
$actual = @($targets | ForEach-Object { $_.name } | Sort-Object)
if ($targets.Count -ne 8 -or (Compare-Object -ReferenceObject $expected -DifferenceObject $actual)) {
    throw 'Canonical provisioning manifest must contain exactly the eight remaining private targets.'
}

$plan = foreach ($target in $targets) {
    $repoName = ($target.name -split '/')[-1]
    if ($target.visibility -ne 'private' -or $target.status -ne 'not-created') {
        throw "Target $repoName is not in the expected private/not-created state."
    }
    if (-not $target.licenseAttestation -or
        $target.licenseAttestation.status -notmatch '^PENDING' -or
        @($target.licenseAttestation.requiredEvidence).Count -eq 0) {
        throw "Target $repoName is missing its license-attestation requirements."
    }
    [pscustomobject]@{
        Repository = "$Owner/$repoName"
        Visibility = 'private'
        Status = 'NOT_CREATED'
        SourceLicense = $target.sourceLicense
        ModelLicense = $target.modelLicense
        LicenseStatus = $target.licenseAttestation.status
        RequiredEvidence = @($target.licenseAttestation.requiredEvidence)
    }
}

[pscustomobject]@{
    Status = 'PLAN_ONLY'
    TargetCount = $targets.Count
    SideEffects = [pscustomobject]@{
        RepositoriesCreated = 0
        ModelPulls = 0
        NetworkCalls = 0
        SecretsRead = 0
        SpendUsd = 0
    }
    Targets = @($plan)
} | ConvertTo-Json -Depth 8

# This script deliberately does not invoke gh, read credentials, create repositories,
# change visibility, clone/pull source, download model weights, or spend money.
