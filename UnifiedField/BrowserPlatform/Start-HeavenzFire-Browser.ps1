[CmdletBinding()]
param([int]$Port = 18889)

$ErrorActionPreference = 'Stop'
$required = [version]'20.18.0'
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { throw 'Node.js 20.18 or later is required.' }
$version = [version]((& node -p "process.versions.node").Trim())
if ($version -lt $required) { throw "Node.js 20.18 or later is required. Found $version." }
if (-not (Test-Path (Join-Path $PSScriptRoot 'node_modules\playwright'))) {
    throw 'Dependencies are missing. Run .\Install-HeavenzFire-Browser.ps1 first.'
}
$env:HF_BROWSER_MODE = 'local'
$env:HF_BROWSER_HOST = '127.0.0.1'
$env:HF_BROWSER_PORT = [string]$Port
Push-Location $PSScriptRoot
try { & node .\server.cjs } finally { Pop-Location }
