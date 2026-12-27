[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$worldPath = Join-Path $PSScriptRoot 'Selene-World.html'
if (-not (Test-Path -LiteralPath $worldPath -PathType Leaf)) {
    throw "Selene world artifact not found: $worldPath"
}
$resolved = (Resolve-Path -LiteralPath $worldPath).Path
Start-Process -FilePath $resolved
Write-Output "Selene world opened: $resolved"
