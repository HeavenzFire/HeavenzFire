[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$TokenFile = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state\mcp-token.dpapi'
if (-not (Test-Path $TokenFile)) { throw 'MCP token has not been created. Start HeavenzFire MCP first.' }
Add-Type -AssemblyName System.Security
$Encrypted = [Convert]::FromBase64String((Get-Content -Raw $TokenFile).Trim())
$Bytes = [Security.Cryptography.ProtectedData]::Unprotect($Encrypted,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
try {
    $Token = [Text.Encoding]::UTF8.GetString($Bytes)
    Set-Clipboard -Value $Token
    Write-Host 'HeavenzFire MCP bearer key copied to clipboard. Paste it only into the connector secret field.'
} finally {
    [Array]::Clear($Bytes,0,$Bytes.Length)
    [Array]::Clear($Encrypted,0,$Encrypted.Length)
    $Token = $null
}
