[CmdletBinding(SupportsShouldProcess = $true)]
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
    @($catalog.engines | Where-Object { $_.repoStatus -eq 'provisioning-required' } | ForEach-Object { $_.privateRepo })
    @($catalog.suppliedBrains | Where-Object { $_.repoStatus -eq 'provisioning-required' } | ForEach-Object { $_.privateRepo })
) | ForEach-Object { ($_ -split '/')[-1] } | Sort-Object
$actual = @($targets | ForEach-Object { $_.name } | Sort-Object)
if ($targets.Count -ne 8 -or (Compare-Object -ReferenceObject $expected -DifferenceObject $actual)) {
    throw 'Canonical provisioning manifest does not exactly match the eight catalog provisioning-required privateRepo targets.'
}

$gh = Get-Command gh -ErrorAction SilentlyContinue
if (-not $gh) { throw 'GitHub CLI (gh) is required; no repository changes were made.' }
$login = (& gh api user --jq '.login' 2>$null)
if ($LASTEXITCODE -ne 0 -or $login -ne $Owner) {
    throw "Authenticated GitHub CLI account must be $Owner; no repository changes were made."
}

foreach ($target in $targets) {
    $repoName = ($target.name -split '/')[-1]
    if ($repoName -notmatch '^heavenzfire-(inference-(whisper|embeddings|ollama|llama-cpp|openai-compat)|brain-samples-(gpt|gemini|muse))$') {
        throw "Unexpected canonical private target name '$($target.name)'; refusing provisioning."
    }
    $fullName = "$Owner/$repoName"
    $description = $target.purpose
    $existingPrivate = (& gh api "repos/$fullName" --jq '.private' 2>$null)
    $lookupExit = $LASTEXITCODE
    if ($lookupExit -eq 0) {
        if ($existingPrivate -ne 'true') {
            throw "$fullName exists but is not private; refusing to change visibility."
        }
        Write-Output "PRIVATE_EXISTS $fullName"
        continue
    }
    if ($PSCmdlet.ShouldProcess($fullName, 'Create private GitHub repository')) {
        & gh repo create $fullName --private --description $description --confirm | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Repository creation failed for $fullName." }
        $verifiedPrivate = (& gh api "repos/$fullName" --jq '.private' 2>$null)
        if ($LASTEXITCODE -ne 0 -or $verifiedPrivate -ne 'true') {
            throw "Private visibility verification failed for $fullName."
        }
        Write-Output "PRIVATE_CREATED $fullName"
    }
}
Write-Output 'PRIVATE_INFERENCE_REPOSITORIES_VERIFIED'
