[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$HubUrl,
    [string]$PeerId,
    [string]$InferenceUrl = 'http://127.0.0.1:11434',
    [string]$Model = 'qwen2.5:0.5b',
    [switch]$SkipBrainProvision,
    [switch]$ResetToken
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Entry = Join-Path $PSScriptRoot 'peerlink.cjs'
$Node = Get-Command node -ErrorAction SilentlyContinue
if (-not $Node) { throw 'Node.js 18+ is required on each worker machine.' }
$Version = (& node --version).Trim()
if ($Version -notmatch '^v(18|19|2[0-9])\.') { throw "Node.js 18+ is required; found $Version." }

$Hub = [Uri]$HubUrl
$HubLoopback = $Hub.Host -in @('127.0.0.1','localhost','::1','[::1]')
if ((-not $HubLoopback -and $Hub.Scheme -ne 'https') -or
    ($HubLoopback -and $Hub.Scheme -notin @('http','https')) -or
    $Hub.UserInfo -or $Hub.Query -or $Hub.Fragment -or $Hub.AbsolutePath -ne '/') {
    throw 'HubUrl must be an HTTPS origin (HTTP is allowed only for loopback testing), with no credentials, path, query, or fragment.'
}
$Inference = [Uri]$InferenceUrl
if ($Inference.Host -notin @('127.0.0.1','localhost','::1','[::1]') -or
    $Inference.Scheme -notin @('http','https') -or
    $Inference.UserInfo -or $Inference.Query -or $Inference.Fragment -or $Inference.AbsolutePath -ne '/') {
    throw 'InferenceUrl must be a credential-free loopback OpenAI-compatible endpoint.'
}
if (-not $PeerId) { $PeerId = 'worker-' + ($env:COMPUTERNAME -replace '[^A-Za-z0-9._-]','-') }
if ($PeerId -notmatch '^[A-Za-z0-9._-]{1,64}$') { throw 'PeerId must contain only letters, numbers, dot, underscore, or dash (1-64 chars).' }

if ($Inference.Port -eq 11434) {
    if (-not $SkipBrainProvision) {
        $Ollama = Get-Command ollama -ErrorAction SilentlyContinue
        if (-not $Ollama) {
            throw 'Ollama is required for local worker inference. Install Ollama, then rerun this launcher.'
        }

        $Ready = $false
        try {
            Invoke-RestMethod -Uri ($InferenceUrl.TrimEnd('/') + '/api/tags') -TimeoutSec 4 | Out-Null
            $Ready = $true
        } catch {
            $Serve = Start-Process -FilePath $Ollama.Source -ArgumentList @('serve') -WindowStyle Hidden -PassThru
            $Deadline = [DateTime]::UtcNow.AddSeconds(30)
            do {
                Start-Sleep -Milliseconds 500
                try {
                    Invoke-RestMethod -Uri ($InferenceUrl.TrimEnd('/') + '/api/tags') -TimeoutSec 4 | Out-Null
                    $Ready = $true
                    break
                } catch {
                    if ($Serve.HasExited) { throw "Ollama serve exited with code $($Serve.ExitCode)." }
                }
            } while ([DateTime]::UtcNow -lt $Deadline)
        }
        if (-not $Ready) { throw "Ollama did not become ready at $InferenceUrl within 30 seconds." }

        & $Ollama.Source pull $Model
        if ($LASTEXITCODE -ne 0) { throw "Ollama failed to pull model '$Model' (exit $LASTEXITCODE)." }
    }

    $Tags = Invoke-RestMethod -Uri ($InferenceUrl.TrimEnd('/') + '/api/tags') -TimeoutSec 4
    $Installed = @($Tags.models | ForEach-Object { if ($_.name) { $_.name } elseif ($_.model) { $_.model } } | Where-Object { $_ })
    if ($Installed -notcontains $Model) {
        throw "Model '$Model' is not installed on this worker. Installed models: $($Installed -join ', ')"
    }
}

$StateDir = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state'
New-Item -ItemType Directory -Path $StateDir -Force | Out-Null
$TokenFile = Join-Path $StateDir 'peerlink-worker-token.dpapi'
Add-Type -AssemblyName System.Security
if ($ResetToken -and (Test-Path -LiteralPath $TokenFile)) { Remove-Item -LiteralPath $TokenFile -Force }
if (Test-Path -LiteralPath $TokenFile) {
    $Encrypted = [Convert]::FromBase64String((Get-Content -LiteralPath $TokenFile -Raw).Trim())
    $TokenBytes = [Security.Cryptography.ProtectedData]::Unprotect($Encrypted, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
    try { $Token = [Text.Encoding]::UTF8.GetString($TokenBytes) }
    finally {
        [Array]::Clear($TokenBytes, 0, $TokenBytes.Length)
        [Array]::Clear($Encrypted, 0, $Encrypted.Length)
    }
} else {
    $Secure = Read-Host 'Paste the controller PeerLink bearer token' -AsSecureString
    $Bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure)
    try { $Token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($Bstr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Bstr) }
    if (-not $Token -or $Token.Length -lt 32) { throw 'PeerLink bearer token must contain at least 32 characters.' }
    $Plain = [Text.Encoding]::UTF8.GetBytes($Token)
    try {
        $Encrypted = [Security.Cryptography.ProtectedData]::Protect($Plain, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
        [Convert]::ToBase64String($Encrypted) | Set-Content -LiteralPath $TokenFile -NoNewline
    } finally {
        [Array]::Clear($Plain, 0, $Plain.Length)
        if ($Encrypted) { [Array]::Clear($Encrypted, 0, $Encrypted.Length) }
        $Secure = $null
    }
}
if (-not $Token -or $Token.Length -lt 32) { throw 'Stored PeerLink token is invalid. Use -ResetToken to provision it again.' }

$env:HF_PEERLINK_HUB_URL = $Hub.AbsoluteUri.TrimEnd('/') + '/'
$env:HF_PEERLINK_TOKEN = $Token
$env:HF_PEERLINK_PEER_ID = $PeerId
$env:HF_PEERLINK_INFERENCE_URL = $InferenceUrl.TrimEnd('/')
$env:HF_PEERLINK_MODEL = $Model
Write-Host "Starting inference-only PeerLink worker '$PeerId' for model '$Model'."
Write-Host 'Press Ctrl+C to stop. The bearer token is DPAPI-protected and is not printed.'
Push-Location $RepoRoot
try { & node $Entry agent }
finally {
    Pop-Location
    $env:HF_PEERLINK_TOKEN = $null
    $Token = $null
}
