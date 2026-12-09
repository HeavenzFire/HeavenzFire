[CmdletBinding()]
param([switch]$SkipBrowserDownload)

$ErrorActionPreference = 'Stop'
$required = [version]'20.18.0'
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { throw 'Node.js 20.18 or later is required.' }
$version = [version]((& node -p "process.versions.node").Trim())
if ($version -lt $required) { throw "Node.js 20.18 or later is required. Found $version." }

Push-Location $PSScriptRoot
try {
    Write-Host 'Installing HeavenzFire Browser Platform dependencies...'
    & npm install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
    if (-not $SkipBrowserDownload) {
        Write-Host 'Installing the Playwright Chromium runtime...'
        & npx playwright install chromium
        if ($LASTEXITCODE -ne 0) { throw 'Playwright Chromium installation failed.' }
    }
    Write-Host 'HeavenzFire Browser Platform is installed.'
    Write-Host 'The ChatGPT local MCP bridge starts the browser service automatically when a browser tool is first called.'
} finally {
    Pop-Location
}
