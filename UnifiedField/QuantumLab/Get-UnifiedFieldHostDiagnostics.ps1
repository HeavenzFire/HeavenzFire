[CmdletBinding()]
param(
    [ValidateRange(1, 720)]
    [int]$SinceHours = 72,
    [ValidateRange(10, 1000)]
    [int]$MaxEventsPerLog = 250,
    [string]$OutputDirectory = (Join-Path $env:LOCALAPPDATA 'HeavenzFire\Diagnostics')
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Get-EventMetadata {
    param([Parameter(Mandatory = $true)][string]$LogName,[Parameter(Mandatory = $true)][datetime]$StartTime,[int[]]$EventIds)
    try {
        $log = Get-WinEvent -ListLog $LogName -ErrorAction Stop
        if (-not $log.IsEnabled) { return [pscustomobject]@{ log=$LogName; available=$true; enabled=$false; events=@(); warning='Log is disabled.' } }
        $filter = @{ LogName=$LogName; StartTime=$StartTime }
        if ($EventIds -and $EventIds.Count -gt 0) { $filter.Id = $EventIds }
        $events = @(Get-WinEvent -FilterHashtable $filter -MaxEvents $MaxEventsPerLog -ErrorAction SilentlyContinue | ForEach-Object {
            [pscustomobject]@{
                timeUtc=$_.TimeCreated.ToUniversalTime().ToString('o')
                provider=[string]$_.ProviderName
                eventId=[int]$_.Id
                level=[int]$_.Level
                recordId=[long]$_.RecordId
                log=[string]$_.LogName
            }
        })
        return [pscustomobject]@{ log=$LogName; available=$true; enabled=$true; events=$events; warning=$null }
    }
    catch { return [pscustomobject]@{ log=$LogName; available=$false; enabled=$false; events=@(); warning=$_.Exception.Message } }
}

$startedUtc=[datetime]::UtcNow
$since=$startedUtc.AddHours(-$SinceHours)
$warnings=New-Object System.Collections.Generic.List[string]
$os=$null
try {
    $osInfo=Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop
    $os=[pscustomobject]@{ caption=[string]$osInfo.Caption; version=[string]$osInfo.Version; buildNumber=[string]$osInfo.BuildNumber; lastBootUtc=([datetime]$osInfo.LastBootUpTime).ToUniversalTime().ToString('o') }
} catch { $warnings.Add("Operating system inventory unavailable: $($_.Exception.Message)") }

$tpm=$null
try {
    $tpmInfo=Get-Tpm -ErrorAction Stop
    $tpm=[pscustomobject]@{
        tpmPresent=[bool]$tpmInfo.TpmPresent; tpmReady=[bool]$tpmInfo.TpmReady
        tpmEnabled=[bool]$tpmInfo.TpmEnabled; tpmActivated=[bool]$tpmInfo.TpmActivated
        tpmOwned=[bool]$tpmInfo.TpmOwned; restartPending=[bool]$tpmInfo.RestartPending
        manufacturerId=[string]$tpmInfo.ManufacturerIdTxt; manufacturerVersion=[string]$tpmInfo.ManufacturerVersion
    }
} catch { $warnings.Add("TPM status unavailable: $($_.Exception.Message)") }

$bitlocker=@()
try {
    if (Get-Command Get-BitLockerVolume -ErrorAction SilentlyContinue) {
        $bitlocker=@(Get-BitLockerVolume -ErrorAction Stop | ForEach-Object {
            [pscustomobject]@{
                mountPoint=[string]$_.MountPoint; volumeType=[string]$_.VolumeType
                volumeStatus=[string]$_.VolumeStatus; protectionStatus=[string]$_.ProtectionStatus
                encryptionPercentage=[int]$_.EncryptionPercentage; lockStatus=[string]$_.LockStatus
            }
        })
    } else { $warnings.Add('Get-BitLockerVolume is unavailable on this system.') }
} catch { $warnings.Add("BitLocker status unavailable: $($_.Exception.Message)") }

$secureBoot=$null
try { $secureBoot=[bool](Confirm-SecureBootUEFI -ErrorAction Stop) }
catch { $warnings.Add("Secure Boot state unavailable: $($_.Exception.Message)") }

$logNames=@('System','Microsoft-Windows-BitLocker-API/Management','Microsoft-Windows-TPM-WMI/Admin')
$eventLogs=@()
foreach ($logName in $logNames) {
    $ids=$null
    if ($logName -eq 'System') { $ids=@(12,13,14,41,1001,1074,6005,6006,6008) }
    $result=Get-EventMetadata -LogName $logName -StartTime $since -EventIds $ids
    $eventLogs+=$result
    if ($result.warning) { $warnings.Add($logName + ': ' + $result.warning) }
}

$dumpFiles=@()
foreach ($dumpPath in @((Join-Path $env:SystemRoot 'Minidump'),$env:SystemRoot)) {
    if (Test-Path -LiteralPath $dumpPath -PathType Container) {
        $pattern=if ($dumpPath -like '*Minidump') { '*.dmp' } else { 'MEMORY.DMP' }
        $dumpFiles+=@(Get-ChildItem -LiteralPath $dumpPath -Filter $pattern -File -ErrorAction SilentlyContinue | ForEach-Object {
            [pscustomobject]@{ fileName=$_.Name; lengthBytes=[long]$_.Length; modifiedUtc=$_.LastWriteTimeUtc.ToString('o') }
        })
    }
}

$report=[ordered]@{
    schemaVersion='heavenzfire.host-diagnostics.v1'
    sessionId=[guid]::NewGuid().ToString()
    collectedAtUtc=$startedUtc.ToString('o')
    windowStartUtc=$since.ToString('o')
    computerName=[Environment]::MachineName
    operatingSystem=$os
    tpm=$tpm
    secureBootEnabled=$secureBoot
    bitlockerVolumes=$bitlocker
    eventLogs=$eventLogs
    crashDumpInventory=$dumpFiles
    warnings=@($warnings)
    collectionBoundary='Read-only metadata collection. No recovery passwords, key protectors, volume contents, dump contents, firmware settings, or TPM secrets are collected.'
}
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
$fileName='host-diagnostics-{0}.json' -f $startedUtc.ToString('yyyyMMdd-HHmmss')
$outputPath=Join-Path $OutputDirectory $fileName
$json=$report | ConvertTo-Json -Depth 8
$utf8=New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($outputPath,$json + [Environment]::NewLine,$utf8)
$hash=(Get-FileHash -LiteralPath $outputPath -Algorithm SHA256).Hash.ToLowerInvariant()
[System.IO.File]::WriteAllText(($outputPath + '.sha256'),($hash + '  ' + $fileName + [Environment]::NewLine),$utf8)
[pscustomobject]@{
    ok=$true; sessionId=$report.sessionId; reportPath=$outputPath; sha256=$hash
    eventCount=@($eventLogs | ForEach-Object { $_.events }).Count
    warningCount=$warnings.Count; bitlockerVolumeCount=$bitlocker.Count
} | Format-List
