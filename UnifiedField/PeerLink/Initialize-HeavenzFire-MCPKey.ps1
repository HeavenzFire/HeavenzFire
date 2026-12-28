[CmdletBinding()]
param([switch]$InitializeNewCredential)

$ErrorActionPreference = 'Stop'
$State = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state'
$TokenFile = Join-Path $State 'mcp-token.dpapi'
$VerifierFile = Join-Path $State 'mcp-token.verifier'
$LegacyVerifierFile = Join-Path $State 'mcp-token.sha256'
New-Item -ItemType Directory -Path $State -Force | Out-Null
Add-Type -AssemblyName System.Security

function Get-HfMcpTokenHash([string]$Token) {
    $Sha = [Security.Cryptography.SHA256]::Create()
    try {
        $Bytes = [Text.Encoding]::UTF8.GetBytes($Token)
        try { return ([BitConverter]::ToString($Sha.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant() }
        finally { [Array]::Clear($Bytes,0,$Bytes.Length) }
    } finally { $Sha.Dispose() }
}
function Write-HfMcpVerifierIfMissing([string]$File,[string]$Hash) {
    $Temporary = $File + '.' + [guid]::NewGuid().ToString('N') + '.tmp'
    try {
        [IO.File]::WriteAllText($Temporary,$Hash,[Text.Encoding]::ASCII)
        if (Test-Path -LiteralPath $File) { throw 'Verifier appeared during migration; refusing overwrite.' }
        [IO.File]::Move($Temporary,$File)
    } finally {
        if (Test-Path -LiteralPath $Temporary) { Remove-Item -LiteralPath $Temporary -Force }
    }
}

if (Test-Path -LiteralPath $TokenFile) {
    $Encrypted = [Convert]::FromBase64String((Get-Content -LiteralPath $TokenFile -Raw).Trim())
    try {
        $Plain = [Security.Cryptography.ProtectedData]::Unprotect(
            $Encrypted,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser
        )
        try { $Token = [Text.Encoding]::UTF8.GetString($Plain) }
        finally { [Array]::Clear($Plain,0,$Plain.Length) }
    } finally { [Array]::Clear($Encrypted,0,$Encrypted.Length) }
    if (-not $Token -or $Token.Length -lt 40) { throw 'existing_dpapi_owner_credential_invalid; preserved' }
    $Hash = Get-HfMcpTokenHash $Token
    $Token = $null

    $Existing = @()
    if (Test-Path -LiteralPath $VerifierFile) { $Existing += $VerifierFile }
    if (Test-Path -LiteralPath $LegacyVerifierFile) { $Existing += $LegacyVerifierFile }
    foreach ($File in $Existing) {
        $Value = (Get-Content -LiteralPath $File -Raw).Trim().ToLowerInvariant()
        if ($Value.Length -ne 64 -or $Value -notmatch '^[a-f0-9]+$' -or $Value -cne $Hash) {
            throw 'existing_dpapi_owner_verifier_mismatch; credential_and_verifiers_preserved'
        }
    }
    if ($Existing.Count -eq 0) {
        Write-HfMcpVerifierIfMissing -File $VerifierFile -Hash $Hash
        Write-Host 'Existing DPAPI owner credential validated; verifier migration completed without credential rotation.'
    } else {
        Write-Host 'Existing DPAPI owner credential and verifier validated; neither was changed.'
    }
    Write-Host ('Fingerprint: ' + $Hash.Substring(0,16))
    exit 0
}

if ((Test-Path -LiteralPath $VerifierFile) -or (Test-Path -LiteralPath $LegacyVerifierFile)) {
    throw 'owner_verifier_exists_without_dpapi_credential; refusing credential replacement'
}
if (-not $InitializeNewCredential) {
    throw 'No DPAPI owner credential exists. Re-run only with -InitializeNewCredential to explicitly create the first credential.'
}

$Bytes = New-Object byte[] 48
$Rng = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $Rng.GetBytes($Bytes) } finally { $Rng.Dispose() }
$Token = [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
$Plain = [Text.Encoding]::UTF8.GetBytes($Token)
$TemporaryToken = $TokenFile + '.' + [guid]::NewGuid().ToString('N') + '.tmp'
$TemporaryVerifier = $VerifierFile + '.' + [guid]::NewGuid().ToString('N') + '.tmp'
try {
    $Encrypted = [Security.Cryptography.ProtectedData]::Protect(
        $Plain,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser
    )
    $Hash = Get-HfMcpTokenHash $Token
    if ((Test-Path -LiteralPath $TokenFile) -or (Test-Path -LiteralPath $VerifierFile) -or (Test-Path -LiteralPath $LegacyVerifierFile)) {
        throw 'credential_state_changed_during_initialization; no existing file was overwritten'
    }
    [IO.File]::WriteAllText($TemporaryToken,[Convert]::ToBase64String($Encrypted),[Text.Encoding]::ASCII)
    [IO.File]::WriteAllText($TemporaryVerifier,$Hash,[Text.Encoding]::ASCII)
    [IO.File]::Move($TemporaryToken,$TokenFile)
    [IO.File]::Move($TemporaryVerifier,$VerifierFile)
    Write-Host 'First DPAPI owner credential initialized. Secret value was not displayed.'
    Write-Host ('Fingerprint: ' + $Hash.Substring(0,16))
} finally {
    foreach ($File in @($TemporaryToken,$TemporaryVerifier)) {
        if (Test-Path -LiteralPath $File) { Remove-Item -LiteralPath $File -Force }
    }
    [Array]::Clear($Bytes,0,$Bytes.Length)
    [Array]::Clear($Plain,0,$Plain.Length)
    if ($Encrypted) { [Array]::Clear($Encrypted,0,$Encrypted.Length) }
    $Token = $null
}
