[CmdletBinding()]
param([switch]$ReplaceExisting)

$ErrorActionPreference = 'Stop'
$State = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state'
$TokenFile = Join-Path $State 'mcp-token.dpapi'
$VerifierFile = Join-Path $State 'mcp-token.sha256'
$WatchdogLock = Join-Path $State 'mcp-watchdog.lock'
New-Item -ItemType Directory -Path $State -Force | Out-Null
if ((Test-Path -LiteralPath $TokenFile) -and (Test-Path -LiteralPath $VerifierFile) -and -not $ReplaceExisting) {
    Write-Host 'Persistent HeavenzFire MCP owner credential already exists; it was not changed.'
    return
}
if ((Test-Path -LiteralPath $TokenFile) -and -not $ReplaceExisting) {
    throw 'A legacy DPAPI credential exists without a verifier file. It was not changed. Run with -ReplaceExisting only if you explicitly approve rotating this credential and updating client secrets.'
}
if ($ReplaceExisting -and (Test-Path -LiteralPath $WatchdogLock)) {
    throw 'Use Revoke-HeavenzFire-MCPKey.ps1 while the watchdog is running; initialization replacement is only for pre-watchdog legacy migration.'
}

Add-Type -AssemblyName System.Security
$Bytes = New-Object byte[] 48
$Rng = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $Rng.GetBytes($Bytes) } finally { $Rng.Dispose() }
$Token = [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
$Plain = [Text.Encoding]::UTF8.GetBytes($Token)
try {
    $Encrypted = [Security.Cryptography.ProtectedData]::Protect(
        $Plain, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser
    )
    $Hash = [Security.Cryptography.SHA256]::Create()
    try { $Verifier = ([BitConverter]::ToString($Hash.ComputeHash($Plain))).Replace('-','').ToLowerInvariant() }
    finally { $Hash.Dispose() }
    $TokenTemporary = $TokenFile + '.new'
    $VerifierTemporary = $VerifierFile + '.new'
    [Convert]::ToBase64String($Encrypted) | Set-Content -LiteralPath $TokenTemporary -NoNewline
    Set-Content -LiteralPath $VerifierTemporary -Value $Verifier -NoNewline -Encoding ASCII
    Move-Item -LiteralPath $TokenTemporary -Destination $TokenFile -Force
    Move-Item -LiteralPath $VerifierTemporary -Destination $VerifierFile -Force
    Write-Host ('Persistent owner credential created. Fingerprint: ' + $Verifier.Substring(0,16))
} finally {
    foreach ($Temporary in @($TokenFile + '.new', $VerifierFile + '.new')) {
        if (Test-Path -LiteralPath $Temporary) { Remove-Item -LiteralPath $Temporary -Force }
    }
    [Array]::Clear($Bytes,0,$Bytes.Length)
    [Array]::Clear($Plain,0,$Plain.Length)
    if ($Encrypted) { [Array]::Clear($Encrypted,0,$Encrypted.Length) }
    $Token = $null
}
