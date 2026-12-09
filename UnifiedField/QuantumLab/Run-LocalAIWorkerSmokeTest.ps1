[CmdletBinding()]
param(
    [string]$Model,
    [ValidateRange(16, 256)]
    [int]$NumPredict = 64,
    [ValidateRange(5, 180)]
    [int]$TimeoutSeconds = 90
)

$ErrorActionPreference = 'Stop'
$Endpoint = 'http://127.0.0.1:11434/api/generate'
$CandidateModels = @(
    'qwen2.5:0.5b',
    'heavenzfire-runtime:latest',
    'heavenzfire:latest',
    'llama3.2:1b'
)

if ([string]::IsNullOrWhiteSpace($Model)) {
    $Tags = Invoke-RestMethod -Method Get -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 5
    $Installed = @($Tags.models | ForEach-Object { [string]$_.name })
    $Model = $CandidateModels | Where-Object { $Installed -contains $_ } | Select-Object -First 1
}
if ([string]::IsNullOrWhiteSpace($Model) -or $CandidateModels -notcontains $Model) {
    throw 'No approved local smoke-test model is installed. Supply one of the listed local models.'
}

$Request = @{
    model = $Model
    prompt = 'Return a short readiness statement. Do not claim to have performed actions.'
    stream = $false
    options = @{
        num_predict = $NumPredict
        temperature = 0
    }
}
$Response = Invoke-RestMethod -Method Post -Uri $Endpoint -ContentType 'application/json' -Body ($Request | ConvertTo-Json -Depth 6) -TimeoutSec $TimeoutSeconds
$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$EvidenceDir = Join-Path $env:TEMP ('worker-smoke-' + $Stamp)
New-Item -ItemType Directory -Path $EvidenceDir -Force | Out-Null
$Evidence = @{
    schema = 'heavenzfire.local-worker-smoke.v1'
    model = $Model
    endpoint = $Endpoint
    completedAt = (Get-Date).ToUniversalTime().ToString('o')
    response = [string]$Response.response
    modelOutputUnverified = $true
}
$EvidencePath = Join-Path $EvidenceDir 'result.json'
$Evidence | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $EvidencePath -Encoding UTF8
[pscustomobject]@{
    status = 'completed'
    model = $Model
    evidencePath = $EvidencePath
    modelOutputUnverified = $true
}
