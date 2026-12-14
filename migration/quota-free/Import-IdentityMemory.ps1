[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$InputPath,
    [switch]$ConfirmImport,
    [switch]$Force,
    [string]$Destination = (Join-Path $env:LOCALAPPDATA 'HeavenzFire\BlackSwan\identity-memory.json')
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $ConfirmImport) { throw 'Import is opt-in. Re-run with -ConfirmImport after reviewing the source file.' }
$Source = (Resolve-Path -LiteralPath $InputPath).Path
$Raw = Get-Content -LiteralPath $Source -Raw -Encoding UTF8
$Data = $Raw | ConvertFrom-Json
if ($null -eq $Data.identity -or $null -eq $Data.memories) { throw 'Expected identity and memories properties.' }
if ($Data.memories -isnot [System.Array]) { throw 'memories must be an array.' }
$Forbidden = '(?i)(password|passwd|secret|token|api.?key|private.?key|cookie|recovery.?code|credential)'
function Test-NoSecrets($Value, $PathName = '$') {
    if ($null -eq $Value) { return }
    if ($Value -is [System.Collections.IDictionary]) {
        foreach ($Key in $Value.Keys) {
            if ([string]$Key -match $Forbidden) { throw "Sensitive field rejected at $PathName.$Key" }
            Test-NoSecrets $Value[$Key] "$PathName.$Key"
        }
    } elseif ($Value -is [pscustomobject]) {
        foreach ($Property in $Value.PSObject.Properties) {
            if ($Property.Name -match $Forbidden) { throw "Sensitive field rejected at $PathName.$($Property.Name)" }
            Test-NoSecrets $Property.Value "$PathName.$($Property.Name)"
        }
    } elseif ($Value -is [System.Array]) {
        foreach ($Item in $Value) { Test-NoSecrets $Item "$PathName[]" }
    }
}
Test-NoSecrets $Data
foreach ($Memory in $Data.memories) {
    if (-not ($Memory.text -is [string]) -or [string]::IsNullOrWhiteSpace($Memory.text)) { throw 'Each memory requires non-empty text.' }
}
$Parent = Split-Path -Parent $Destination
New-Item -ItemType Directory -Path $Parent -Force | Out-Null
if ((Test-Path -LiteralPath $Destination) -and -not $Force) { throw "Destination exists; use -Force only after backing it up: $Destination" }
$Data | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $Destination -Encoding UTF8
Write-Host "Imported $($Data.memories.Count) reviewed memory records to $Destination"
