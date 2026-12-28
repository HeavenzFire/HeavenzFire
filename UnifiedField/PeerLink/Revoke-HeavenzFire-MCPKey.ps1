[CmdletBinding(SupportsShouldProcess=$true, ConfirmImpact='High')]
param([Parameter(Mandatory=$true)][switch]$RevokeCurrent)

$ErrorActionPreference = 'Stop'
$State = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state'
$TokenFile = Join-Path $State 'mcp-token.dpapi'
$VerifierFile = Join-Path $State 'mcp-token.verifier'
$LegacyVerifierFile = Join-Path $State 'mcp-token.sha256'
$WatchdogLock = Join-Path $State 'mcp-watchdog.lock'
if (-not (Test-Path -LiteralPath $TokenFile)) { throw 'owner_credential_not_enrolled' }
if (-not (Test-Path -LiteralPath $WatchdogLock)) {
    throw 'Start the supervised MCP watchdog before revoking; standalone MCP sessions cannot be safely restarted by this operation.'
}
$Watchdog = Get-Content -LiteralPath $WatchdogLock -Raw | ConvertFrom-Json
$WatchdogProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $([int]$Watchdog.pid)"
if (-not $WatchdogProcess -or [IO.Path]::GetFileName($WatchdogProcess.ExecutablePath) -notin @('node.exe','node') -or
    $WatchdogProcess.CommandLine -notlike ('*' + (Join-Path $PSScriptRoot 'mcp-watchdog.cjs') + '*')) {
    throw 'The lock does not identify a live HeavenzFire MCP watchdog process; credential state was not changed.'
}
if (-not $PSCmdlet.ShouldProcess('Current HeavenzFire MCP owner credential', 'Revoke and replace')) { return }

Add-Type -AssemblyName System.Security
$Bytes = New-Object byte[] 48
$Rng = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $Rng.GetBytes($Bytes) } finally { $Rng.Dispose() }
$Token = [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
$Plain = [Text.Encoding]::UTF8.GetBytes($Token)
$Temporary = $TokenFile + '.new'
$VerifierTemporary = $VerifierFile + '.new'
$LegacyVerifierTemporary = $LegacyVerifierFile + '.new'
try {
    $Encrypted = [Security.Cryptography.ProtectedData]::Protect(
        $Plain, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser
    )
    $Hash = [Security.Cryptography.SHA256]::Create()
    try { $Verifier = ([BitConverter]::ToString($Hash.ComputeHash($Plain))).Replace('-','').ToLowerInvariant() }
    finally { $Hash.Dispose() }
    [Convert]::ToBase64String($Encrypted) | Set-Content -LiteralPath $Temporary -NoNewline
    Set-Content -LiteralPath $VerifierTemporary -Value $Verifier -NoNewline -Encoding ASCII
    Set-Content -LiteralPath $LegacyVerifierTemporary -Value $Verifier -NoNewline -Encoding ASCII
    Move-Item -LiteralPath $Temporary -Destination $TokenFile -Force
    Move-Item -LiteralPath $VerifierTemporary -Destination $VerifierFile -Force
    Move-Item -LiteralPath $LegacyVerifierTemporary -Destination $LegacyVerifierFile -Force
    Write-Host "Owner credential revoked and replaced. New fingerprint: $($Verifier.Substring(0,16))"
    Write-Host 'The watchdog will restart only its owned MCP process with the new credential; update client secrets afterward.'
} finally {
    foreach ($File in @($Temporary, $VerifierTemporary, $LegacyVerifierTemporary)) {
        if (Test-Path -LiteralPath $File) { Remove-Item -LiteralPath $File -Force }
    }
    [Array]::Clear($Bytes,0,$Bytes.Length)
    [Array]::Clear($Plain,0,$Plain.Length)
    if ($Encrypted) { [Array]::Clear($Encrypted,0,$Encrypted.Length) }
    $Token = $null
}
