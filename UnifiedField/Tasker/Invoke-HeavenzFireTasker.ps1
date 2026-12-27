#requires -Version 5.1
[CmdletBinding()]
param(
    [ValidateSet('List', 'Create', 'Get', 'Pause', 'Resume', 'Cancel', 'RunNow')]
    [string]$Action = 'List',
    [string]$JobId,
    [string]$Name,
    [string]$Handler = 'github.pr-monitor',
    [string]$PayloadJson = '{"repository":"HeavenzFire/HeavenzFire","pullNumber":168}',
    [ValidateRange(60, 31536000)]
    [int]$IntervalSeconds = 86400,
    [string]$RunAt,
    [ValidateRange(1, 5)]
    [int]$MaxAttempts = 3,
    [ValidateRange(1024, 65535)]
    [int]$Port = 18810
)

$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) { throw 'LOCALAPPDATA is not set.' }
$StateRoot = Join-Path $env:LOCALAPPDATA 'HeavenzFire\Tasker'
$TokenPath = Join-Path $StateRoot 'api-token.txt'
if (-not (Test-Path -LiteralPath $TokenPath)) { throw 'Tasker token file missing. Start Tasker first.' }
$Token = (Get-Content -LiteralPath $TokenPath -Raw).Trim()
if ($Token.Length -lt 32) { throw 'Tasker token file is invalid.' }
$BaseUrl = "http://127.0.0.1:$Port"
$Headers = @{ Authorization = 'Bearer ' + $Token }

switch ($Action) {
    'List' {
        Invoke-RestMethod -Method Get -Uri ($BaseUrl + '/api/jobs') -Headers $Headers -TimeoutSec 10 | ConvertTo-Json -Depth 12
    }
    'Create' {
        if ([string]::IsNullOrWhiteSpace($Name)) { throw 'Name is required for Create.' }
        $Payload = ConvertFrom-Json -InputObject $PayloadJson
        if ($RunAt) { $Schedule = @{ kind = 'once'; runAt = $RunAt } }
        else { $Schedule = @{ kind = 'interval'; intervalMs = $IntervalSeconds * 1000 } }
        $Body = @{
            name = $Name
            handler = $Handler
            payload = $Payload
            schedule = $Schedule
            maxAttempts = $MaxAttempts
        } | ConvertTo-Json -Depth 12
        Invoke-RestMethod -Method Post -Uri ($BaseUrl + '/api/jobs') -Headers $Headers -ContentType 'application/json' -Body $Body -TimeoutSec 10 | ConvertTo-Json -Depth 12
    }
    default {
        if ([string]::IsNullOrWhiteSpace($JobId)) { throw 'JobId is required for this action.' }
        $Route = switch ($Action) {
            'Get' { '' }
            'Pause' { '/pause' }
            'Resume' { '/resume' }
            'Cancel' { '/cancel' }
            'RunNow' { '/run-now' }
        }
        if ($Action -eq 'Get') {
            Invoke-RestMethod -Method Get -Uri ($BaseUrl + '/api/jobs/' + $JobId) -Headers $Headers -TimeoutSec 10 | ConvertTo-Json -Depth 12
        } else {
            Invoke-RestMethod -Method Post -Uri ($BaseUrl + '/api/jobs/' + $JobId + $Route) -Headers $Headers -ContentType 'application/json' -Body '{}' -TimeoutSec 30 | ConvertTo-Json -Depth 12
        }
    }
}
