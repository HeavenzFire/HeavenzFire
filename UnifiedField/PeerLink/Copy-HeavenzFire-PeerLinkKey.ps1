[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$TokenFile = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state\peerlink-token.dpapi'
if (-not (Test-Path -LiteralPath $TokenFile)) { throw 'PeerLink token has not been created. Start the HeavenzFire Bridge first.' }
Add-Type -AssemblyName System.Security
$Encrypted = [Convert]::FromBase64String((Get-Content -LiteralPath $TokenFile -Raw).Trim())
$Bytes = [Security.Cryptography.ProtectedData]::Unprotect($Encrypted, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
try {
    $Token = [Text.Encoding]::UTF8.GetString($Bytes)
    if ($Token.Length -lt 32) { throw 'Stored PeerLink token is invalid.' }
    Set-Clipboard -Value $Token
    Write-Host 'PeerLink bearer token copied to clipboard. Paste it only into the secure prompt on a trusted worker machine.'
} finally {
    [Array]::Clear($Bytes, 0, $Bytes.Length)
    [Array]::Clear($Encrypted, 0, $Encrypted.Length)
    $Token = $null
}
