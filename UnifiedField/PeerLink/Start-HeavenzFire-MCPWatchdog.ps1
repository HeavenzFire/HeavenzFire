[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Watchdog = Join-Path $PSScriptRoot 'mcp-watchdog.cjs'
$Node = (Get-Command node -ErrorAction Stop).Source
$State = Join-Path $env:LOCALAPPDATA 'HeavenzFire\state'
New-Item -ItemType Directory -Path $State -Force | Out-Null
$VerifierFiles = @((Join-Path $State 'mcp-token.verifier'),(Join-Path $State 'mcp-token.sha256'))
if (-not ($VerifierFiles | Where-Object { Test-Path -LiteralPath $_ })) {
    throw 'Persistent credential verifier is missing. Validate or explicitly initialize it with Initialize-HeavenzFire-MCPKey.ps1.'
}
Write-Host 'HeavenzFire MCP watchdog is active in this visible PowerShell window.'
Write-Host 'Health: http://127.0.0.1:18888/health | Close this window to stop the supervised MCP process.'
Push-Location $Root
try { & $Node $Watchdog }
finally { Pop-Location }
