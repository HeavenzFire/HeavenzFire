[CmdletBinding()]
param([switch]$Foreground)

$ErrorActionPreference = 'Stop'
$base = Join-Path $env:LOCALAPPDATA 'HeavenzFire'
$state = Join-Path $base 'state'
$logs = Join-Path $base 'logs'
New-Item -ItemType Directory -Force -Path $state, $logs | Out-Null

$entry = Join-Path $PSScriptRoot 'desktop-mcp-server.cjs'
$node = Get-Command node -ErrorAction Stop
$nodeVersionText = (& $node.Source --version).Trim().TrimStart('v')
try { $nodeVersion = [version]$nodeVersionText } catch { throw "Unable to determine Node.js version: $nodeVersionText" }
if ($nodeVersion -lt [version]'18.0') { throw 'Node.js 18 or newer is required.' }
if (-not (Test-Path -LiteralPath $entry -PathType Leaf)) { throw "MCP server entry point not found: $entry" }

$tokenFile = Join-Path $state 'desktop-mcp.token'
if (-not (Test-Path -LiteralPath $tokenFile)) {
    $bytes = New-Object byte[] 48
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $token = [Convert]::ToBase64String($bytes)
    [Array]::Clear($bytes, 0, $bytes.Length)
    try {
        $stream = [IO.File]::Open($tokenFile, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
        try {
            $encoded = [Text.Encoding]::ASCII.GetBytes($token)
            $stream.Write($encoded, 0, $encoded.Length)
            $stream.Flush($true)
        } finally { $stream.Dispose() }
    } catch [IO.IOException] {
        if (-not (Test-Path -LiteralPath $tokenFile)) { throw }
    }
}

# Replace inherited and explicit access rules with a current-user-only ACL.
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$acl = Get-Acl -LiteralPath $tokenFile
$acl.SetAccessRuleProtection($true, $false)
foreach ($existingRule in @($acl.Access)) { $acl.RemoveAccessRuleSpecific($existingRule) }
$rule = New-Object Security.AccessControl.FileSystemAccessRule($identity.User, 'FullControl', 'Allow')
$acl.SetAccessRule($rule)
Set-Acl -LiteralPath $tokenFile -AclObject $acl

$env:HF_DESKTOP_MCP_TOKEN = [IO.File]::ReadAllText($tokenFile, [Text.Encoding]::ASCII).Trim()
$env:HF_DESKTOP_ROOTS = "$HOME\Downloads$([IO.Path]::PathSeparator)$HOME\Documents$([IO.Path]::PathSeparator)$HOME\Desktop"
$env:HF_DESKTOP_MCP_PORT = '18991'
$endpoint = 'http://127.0.0.1:18991'

if ($Foreground) {
    & $node.Source $entry
    exit $LASTEXITCODE
}

$stdout = Join-Path $logs 'desktop-mcp.stdout.log'
$stderr = Join-Path $logs 'desktop-mcp.stderr.log'
$process = Start-Process -FilePath $node.Source -ArgumentList @('"' + $entry + '"') -PassThru -WindowStyle Hidden -WorkingDirectory $PSScriptRoot -RedirectStandardOutput $stdout -RedirectStandardError $stderr

$ready = $false
for ($attempt = 0; $attempt -lt 20; $attempt++) {
    Start-Sleep -Milliseconds 500
    if ($process.HasExited) {
        if (Test-Path $stderr) { Get-Content -LiteralPath $stderr -Tail 30 }
        throw "HeavenzFire MCP exited during startup (exit code $($process.ExitCode))."
    }
    try {
        $health = Invoke-RestMethod -Uri "$endpoint/health" -Method Get -TimeoutSec 2
        if ($health.ok -and $health.service -eq 'heavenzfire-desktop-mcp') { $ready = $true; break }
    } catch {}
}
if (-not $ready) {
    Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
    throw 'HeavenzFire MCP did not pass its health check within 10 seconds.'
}

Write-Host '[RUNNING] HeavenzFire native desktop bridge' -ForegroundColor Green
Write-Host "PID: $($process.Id)"
Write-Host "Endpoint: $endpoint/mcp"
Write-Host "Health: $endpoint/health"
Write-Host "Token file: $tokenFile (keep private; never paste its contents)"
Write-Host "Authorized roots: $env:HF_DESKTOP_ROOTS"
Write-Host 'Loopback only. ChatGPT web cannot reach this loopback endpoint directly; remote access needs a separately secured HTTPS MCP ingress.'
