[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [string]$Owner = 'HeavenzFire'
)

$ErrorActionPreference = 'Stop'
$targets = @(
    @{ Name = 'hf-inference-whisper'; Description = 'Private HeavenzFire Whisper inference adapter and runtime integration.' },
    @{ Name = 'hf-inference-embeddings'; Description = 'Private HeavenzFire embeddings inference adapter and runtime integration.' },
    @{ Name = 'hf-inference-ollama'; Description = 'Private HeavenzFire Ollama loopback inference adapter and runtime integration.' },
    @{ Name = 'hf-inference-llama-cpp'; Description = 'Private HeavenzFire llama.cpp loopback inference adapter and runtime integration.' },
    @{ Name = 'hf-inference-openai-compat'; Description = 'Private HeavenzFire OpenAI-compatible loopback inference adapter and runtime integration.' },
    @{ Name = 'hf-inference-supplied-gpt'; Description = 'Private HeavenzFire supplied-result GPT receipt and provenance adapter; no provider calls.' },
    @{ Name = 'hf-inference-gemini'; Description = 'Private HeavenzFire supplied-result Gemini receipt and provenance adapter; no provider calls.' },
    @{ Name = 'hf-inference-muse'; Description = 'Private HeavenzFire supplied-result Muse receipt and provenance adapter; no provider calls.' }
)

$gh = Get-Command gh -ErrorAction SilentlyContinue
if (-not $gh) { throw 'GitHub CLI (gh) is required; no repository changes were made.' }
$login = (& gh api user --jq '.login' 2>$null)
if ($LASTEXITCODE -ne 0 -or $login -ne $Owner) {
    throw "Authenticated GitHub CLI account must be $Owner; no repository changes were made."
}

foreach ($target in $targets) {
    $fullName = "$Owner/$($target.Name)"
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
        & gh repo create $fullName --private --description $target.Description --confirm | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Repository creation failed for $fullName." }

        $verifiedPrivate = (& gh api "repos/$fullName" --jq '.private' 2>$null)
        if ($LASTEXITCODE -ne 0 -or $verifiedPrivate -ne 'true') {
            throw "Private visibility verification failed for $fullName."
        }
        Write-Output "PRIVATE_CREATED $fullName"
    }
}

Write-Output 'PRIVATE_INFERENCE_REPOSITORIES_VERIFIED'
