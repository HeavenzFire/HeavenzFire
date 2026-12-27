$ErrorActionPreference = "Stop"
$null = Get-Command node -ErrorAction Stop
$git = Get-Command git -ErrorAction Stop
$major = [int]((node -p "process.versions.node.split('.')[0]"))
if ($major -lt 20) { throw "Node.js 20 or newer is required." }
$gitVersion = git --version
if ($LASTEXITCODE -ne 0) { throw "Git is required." }
Push-Location $PSScriptRoot
try {
  npm test
  if ($LASTEXITCODE -ne 0) { throw "Forge acceptance tests failed." }
} finally { Pop-Location }
Write-Host "Forge M1 prerequisites and tests passed. Start with: npm start"
Write-Host $gitVersion
