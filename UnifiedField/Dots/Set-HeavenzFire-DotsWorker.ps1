[CmdletBinding()]
param(
    [Parameter(Mandatory=$true,ParameterSetName='Enable')][switch]$Enable,
    [Parameter(Mandatory=$true,ParameterSetName='Disable')][switch]$Disable
)

$ErrorActionPreference = 'Stop'
$State = Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots'
$ConfigFile = Join-Path $State 'worker-config.json'
New-Item -ItemType Directory -Path $State -Force | Out-Null

$Config = [ordered]@{
    peerlinkWorkerEnabled = [bool]$Enable
    updatedAt = [DateTime]::UtcNow.ToString('o')
}
$Temporary = $ConfigFile + '.' + [guid]::NewGuid().ToString('N') + '.tmp'
try {
    $Json = $Config | ConvertTo-Json -Depth 4
    [IO.File]::WriteAllText($Temporary,$Json,[Text.Encoding]::UTF8)
    Move-Item -LiteralPath $Temporary -Destination $ConfigFile -Force
    if ($Enable) {
        Write-Host 'Dots PeerLink worker enabled for the current user. Startup still requires valid Dots and PeerLink credentials.'
    } else {
        Write-Host 'Dots PeerLink worker disabled. Existing credentials and journals were not changed.'
    }
} finally {
    if (Test-Path -LiteralPath $Temporary) { Remove-Item -LiteralPath $Temporary -Force }
}
