[CmdletBinding()]
param(
    [switch]$InitializeNewToken,
    [switch]$PersistExistingToken,
    [switch]$LoadIntoCurrentSession
)

$ErrorActionPreference = 'Stop'
$State = Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots'
$TokenFile = Join-Path $State 'dots-token.dpapi'
New-Item -ItemType Directory -Path $State -Force | Out-Null
Add-Type -AssemblyName System.Security

function Get-DotsTokenFingerprint([string]$Value) {
    $Sha = [Security.Cryptography.SHA256]::Create()
    try {
        $Bytes = [Text.Encoding]::UTF8.GetBytes($Value)
        try { return ([BitConverter]::ToString($Sha.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant().Substring(0,16) }
        finally { [Array]::Clear($Bytes,0,$Bytes.Length) }
    } finally { $Sha.Dispose() }
}
function Read-DotsToken([string]$File) {
    $Cipher = [Convert]::FromBase64String((Get-Content -LiteralPath $File -Raw).Trim())
    try {
        $Plain = [Security.Cryptography.ProtectedData]::Unprotect($Cipher,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
        try { return [Text.Encoding]::UTF8.GetString($Plain) }
        finally { [Array]::Clear($Plain,0,$Plain.Length) }
    } finally { [Array]::Clear($Cipher,0,$Cipher.Length) }
}
function Test-DotsToken([string]$Value) {
    return ($Value -and $Value.Length -ge 32 -and $Value -match '^[A-Za-z0-9._~-]+$')
}

if (Test-Path -LiteralPath $TokenFile) {
    $Token = Read-DotsToken $TokenFile
    if (-not (Test-DotsToken $Token)) { throw 'existing_dots_dpapi_token_invalid; preserved_without_rotation' }
    if ($env:HF_DOTS_TOKEN -and $env:HF_DOTS_TOKEN -cne $Token) {
        throw 'existing_dots_dpapi_token_conflicts_with_environment; neither value changed'
    }
    if ($LoadIntoCurrentSession) { $env:HF_DOTS_TOKEN = $Token }
    Write-Host 'Existing Dots DPAPI token validated; no credential was changed.'
    Write-Host ('Fingerprint: ' + (Get-DotsTokenFingerprint $Token))
    $Token = $null
    return
}

if ($InitializeNewToken -and $PersistExistingToken) {
    throw 'Choose either -InitializeNewToken or -PersistExistingToken, not both.'
}
if ($PersistExistingToken) {
    $Token = $env:HF_DOTS_TOKEN
    if (-not (Test-DotsToken $Token)) { throw 'A valid existing HF_DOTS_TOKEN is required; no token was generated.' }
} elseif ($InitializeNewToken) {
    if ($env:HF_DOTS_TOKEN) { throw 'HF_DOTS_TOKEN already exists in the environment; use -PersistExistingToken to preserve it.' }
    $Bytes = New-Object byte[] 48
    $Rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $Rng.GetBytes($Bytes) } finally { $Rng.Dispose() }
    try { $Token = [BitConverter]::ToString($Bytes).Replace('-','').ToLowerInvariant() }
    finally { [Array]::Clear($Bytes,0,$Bytes.Length) }
} else {
    throw 'No Dots DPAPI token exists. Use -PersistExistingToken to protect an existing HF_DOTS_TOKEN, or -InitializeNewToken to create the first token.'
}

$Plain = [Text.Encoding]::UTF8.GetBytes($Token)
$Encrypted = $null
$Temporary = $TokenFile + '.' + [guid]::NewGuid().ToString('N') + '.tmp'
try {
    $Encrypted = [Security.Cryptography.ProtectedData]::Protect($Plain,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    if (Test-Path -LiteralPath $TokenFile) { throw 'Dots token appeared during initialization; refusing overwrite.' }
    [IO.File]::WriteAllText($Temporary,[Convert]::ToBase64String($Encrypted),[Text.Encoding]::ASCII)
    [IO.File]::Move($Temporary,$TokenFile)
    if ($LoadIntoCurrentSession) { $env:HF_DOTS_TOKEN = $Token }
    Write-Host 'Dots DPAPI token persisted. Secret value was not displayed.'
    Write-Host ('Fingerprint: ' + (Get-DotsTokenFingerprint $Token))
} finally {
    if (Test-Path -LiteralPath $Temporary) { Remove-Item -LiteralPath $Temporary -Force }
    [Array]::Clear($Plain,0,$Plain.Length)
    if ($Encrypted) { [Array]::Clear($Encrypted,0,$Encrypted.Length) }
    $Token = $null
}
