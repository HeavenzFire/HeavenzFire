#requires -Version 5.1
[CmdletBinding()]
param(
    [string]$InferenceBaseUrl = 'http://127.0.0.1:11800/v1'
)

$ErrorActionPreference = 'Stop'
$root = Join-Path $env:USERPROFILE 'HeavenzFire\UnifiedField\QuantumLab\LocalAI'
New-Item -ItemType Directory -Path $root -Force | Out-Null
$models = @('heavenzfire-qwen-0.5b')
$prompt = @'
Return ONLY valid JSON with keys task, function_name, code, tests. Write a PowerShell 5.1 function Get-SumSafe that accepts integer array InputValues and returns their sum. Include two test cases as JSON values. Do not claim tests ran. Keep code under 12 lines.
'@
$results = @()
foreach ($model in $models) {
  $entry = [ordered]@{ model=$model; started=(Get-Date -Format o); ok=$false; response=''; error=''; duration_ms=0 }
  $sw = [Diagnostics.Stopwatch]::StartNew()
  try {
    $body = @{ model=$model; messages=@(@{role='system';content='Return only the requested JSON artifact. Do not claim tests ran unless executed.'},@{role='user';content=$prompt}); stream=$false; temperature=0; max_tokens=192 } | ConvertTo-Json -Depth 6
    $answer = Invoke-RestMethod -Uri ($InferenceBaseUrl.TrimEnd('/') + '/chat/completions') -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 90
    $entry.response = [string]$answer.choices[0].message.content
    $entry.ok = -not [string]::IsNullOrWhiteSpace($entry.response)
    if ($entry.ok) {
      try { $null = $entry.response | ConvertFrom-Json -ErrorAction Stop }
      catch { $entry.ok = $false; $entry.error = 'model_response_not_valid_json' }
    }
  } catch { $entry.error = $_.Exception.Message }
  $sw.Stop(); $entry.duration_ms=$sw.ElapsedMilliseconds
  $results += [pscustomobject]$entry
  Write-Output ('MODEL=' + $model + ' OK=' + $entry.ok + ' MS=' + $entry.duration_ms)
}
$jsonPath = Join-Path $root ('worker-smoke-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.json')
$results | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $jsonPath -Encoding UTF8
Write-Output ('RESULT_FILE=' + $jsonPath)
$results | ForEach-Object { Write-Output ('--- ' + $_.model + ' ---'); if ($_.ok) { Write-Output $_.response } else { Write-Output ('ERROR=' + $_.error) } }
Write-Output 'NOTE=This smoke test uses the shared local inference gateway. Model output remains untrusted text and is never executed.'
if (@($results | Where-Object { -not $_.ok }).Count -gt 0) { exit 2 }
