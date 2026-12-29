param(
  [Parameter(Mandatory = $true)]
  [string]$ReportPath
)

$ErrorActionPreference = 'Stop'

function Get-Sha256Hex([string]$Value) {
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($Value)
  $hash = [System.Security.Cryptography.SHA256]::HashData($bytes)
  return [Convert]::ToHexString($hash).ToLowerInvariant()
}

$baseUrl = $env:SUPABASE_URL
$serviceKey = $env:SUPABASE_SERVICE_ROLE_KEY
$ownerId = $env:SUPABASE_OWNER_ID

if ([string]::IsNullOrWhiteSpace($baseUrl) -or
    [string]::IsNullOrWhiteSpace($serviceKey) -or
    [string]::IsNullOrWhiteSpace($ownerId)) {
  Write-Output 'SUPABASE_SYNC_SKIPPED_NOT_CONFIGURED'
  exit 0
}

try {
  if ($ownerId -notmatch '^[0-9a-fA-F-]{36}$') { throw 'owner_id_invalid' }
  if (-not (Test-Path -LiteralPath $ReportPath -PathType Leaf)) { throw 'inference_report_missing' }

  $report = Get-Content -LiteralPath $ReportPath -Raw | ConvertFrom-Json
  if ($report.schema -ne 'heavenzfire.sixteen-role-run-report.v1') { throw 'inference_report_schema_invalid' }

  $headers = @{
    apikey = $serviceKey
    Authorization = "Bearer $serviceKey"
    Prefer = 'return=representation'
  }
  $root = $baseUrl.TrimEnd('/')
  $runId = [string]$report.runId
  if ($runId -notmatch '^[A-Za-z0-9._-]{1,128}$') { throw 'run_id_invalid' }

  $owner = [uri]::EscapeDataString($ownerId)
  $idem = [uri]::EscapeDataString($runId)
  $lookupUri = "$root/rest/v1/hf_jobs?owner_id=eq.$owner&idempotency_key=eq.$idem&select=id"
  $existing = Invoke-RestMethod -Method Get -Uri $lookupUri -Headers $headers -TimeoutSec 20
  $jobId = if (@($existing).Count -gt 0) { [string]$existing[0].id } else { [guid]::NewGuid().ToString() }

  $startedAt = [string]$report.startedAt
  $finishedAt = [string]$report.finishedAt
  $models = @($report.modelsUsed | Where-Object { $_ })
  $model = if ($models.Count -gt 0) { [string]$models[0] } else { 'qwen2.5:0.5b' }
  $receipts = @($report.inferenceReceipts)
  $provider = if ($receipts.Count -gt 0) { [string]$receipts[0].provider } else { 'ollama-local' }
  $jobState = if ($report.ok -eq $true -and $report.qualityGate.passed -eq $true -and $report.status -eq 'succeeded') { 'succeeded' } elseif ($report.executionStarted -eq $true -and $report.status -eq 'review_required') { 'blocked' } elseif ($report.executionStarted -eq $true) { 'failed' } else { 'blocked' }
  $executionMode = 'hybrid'

  $job = [ordered]@{
    id = $jobId
    owner_id = $ownerId
    local_job_id = $runId
    idempotency_key = $runId
    execution_mode = $executionMode
    state = $jobState
    provider = $provider
    model = $model
    created_at = $startedAt
    updated_at = $finishedAt
    execution_started_at = $startedAt
    completed_at = $finishedAt
    evidence_source = 'github-actions'
  }
  $jobBody = ConvertTo-Json -InputObject @($job) -Depth 8 -Compress
  $jobUri = "$root/rest/v1/hf_jobs?on_conflict=owner_id,idempotency_key"
  $jobHeaders = $headers.Clone()
  $jobHeaders.Prefer = 'resolution=merge-duplicates,return=representation'
  Invoke-RestMethod -Method Post -Uri $jobUri -Headers $jobHeaders -ContentType 'application/json' -Body $jobBody -TimeoutSec 20 | Out-Null

  $expectedHashes = @()
  for ($i = 0; $i -lt $receipts.Count; $i++) {
    $source = $receipts[$i]
    $actual = $source.evidenceClass -eq 'actual-local-provider'
    $providerRequestId = if ($source.providerRequestId) { [string]$source.providerRequestId } else { $null }
    if ($actual -and [string]::IsNullOrWhiteSpace($providerRequestId)) {
      throw "actual_receipt_missing_provider_request_id_sequence_$($i + 1)"
    }

    $responseHash = if ($source.responseSha256 -match '^[a-f0-9]{64}$') {
      [string]$source.responseSha256
    } else {
      Get-Sha256Hex ''
    }
    $status = if ($source.status -eq 'success') { 'succeeded' } elseif ($source.status -eq 'failed') { 'failed' } else { 'abstained' }
    $row = [ordered]@{
      id = [string]$source.receiptId
      job_id = $jobId
      owner_id = $ownerId
      inference_sequence = $i + 1
      provider = [string]$source.provider
      model = if ($source.providerModel) { [string]$source.providerModel } else { [string]$source.model }
      execution_mode = $executionMode
      evidence_class = if ($actual) { 'actual' } else { 'simulated' }
      status = $status
      provider_request_id = $providerRequestId
      started_at = [string]$source.startedAt
      completed_at = [string]$source.completedAt
      duration_ms = [math]::Max(0, [int]$source.durationMs)
      output_bytes = [math]::Max(0, [int]$source.outputBytes)
      response_sha256 = $responseHash
    }
    $canonical = ConvertTo-Json -InputObject $row -Depth 8 -Compress
    $receiptHash = Get-Sha256Hex $canonical
    $insert = [ordered]@{}
    foreach ($key in $row.Keys) { $insert[$key] = $row[$key] }
    $insert.receipt_sha256 = $receiptHash
    $expectedHashes += $receiptHash
    $body = ConvertTo-Json -InputObject @($insert) -Depth 8 -Compress
    $uri = "$root/rest/v1/hf_inference_receipts?on_conflict=job_id,inference_sequence"
    $receiptHeaders = $headers.Clone()
    $receiptHeaders.Prefer = 'resolution=ignore-duplicates,return=minimal'
    Invoke-RestMethod -Method Post -Uri $uri -Headers $receiptHeaders -ContentType 'application/json' -Body $body -TimeoutSec 20 | Out-Null
  }

  $readUri = "$root/rest/v1/hf_inference_receipts?owner_id=eq.$owner&job_id=eq.$([uri]::EscapeDataString($jobId))&select=inference_sequence,receipt_sha256&order=inference_sequence.asc"
  $readback = @(Invoke-RestMethod -Method Get -Uri $readUri -Headers $headers -TimeoutSec 20)
  if ($readback.Count -ne $expectedHashes.Count) { throw 'receipt_readback_count_mismatch' }
  for ($i = 0; $i -lt $expectedHashes.Count; $i++) {
    if ([string]$readback[$i].receipt_sha256 -ne $expectedHashes[$i]) { throw "receipt_readback_hash_mismatch_sequence_$($i + 1)" }
  }

  $jobReadback = Invoke-RestMethod -Method Get -Uri "$root/rest/v1/hf_jobs?id=eq.$([uri]::EscapeDataString($jobId))&owner_id=eq.$owner&select=id,state" -Headers $headers -TimeoutSec 20
  if (@($jobReadback).Count -ne 1 -or [string]$jobReadback[0].id -ne $jobId) { throw 'job_readback_mismatch' }

  Write-Output "SUPABASE_SYNC_READBACK_OK receipts=$($readback.Count) state=$($jobReadback[0].state)"
}
catch {
  Write-Error 'SUPABASE_SYNC_FAILED'
  exit 1
}
