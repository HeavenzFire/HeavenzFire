param(
  [Parameter(Mandatory=$true)][string]$ReceiptPath,
  [string]$SupabaseUrl = $env:HF_SUPABASE_URL
)
$ErrorActionPreference = "Stop"
if ([string]::IsNullOrWhiteSpace($SupabaseUrl)) { throw "SUPABASE_URL_NOT_CONFIGURED" }
if ([string]::IsNullOrWhiteSpace($env:HF_SUPABASE_SERVICE_ROLE_KEY)) { throw "SUPABASE_CREDENTIAL_NOT_CONFIGURED" }
$receipt = Get-Content -LiteralPath $ReceiptPath -Raw | ConvertFrom-Json
foreach ($key in @("receipt_id","request_id","agent_id","role","provider","model","status","started_at","completed_at","latency_ms","inference_count","prompt_sha256","output_sha256","host_id")) {
  if ($null -eq $receipt.$key) { throw "RECEIPT_FIELD_MISSING_$key" }
}
$base = $SupabaseUrl.TrimEnd("/")
$headers = @{
  apikey = $env:HF_SUPABASE_SERVICE_ROLE_KEY
  Authorization = "Bearer $($env:HF_SUPABASE_SERVICE_ROLE_KEY)"
  "Content-Type" = "application/json"
}
$payload = $receipt | ConvertTo-Json -Depth 8 -Compress
Invoke-RestMethod -Uri "$base/rest/v1/rpc/record_inference_receipt" -Method Post -Headers $headers -Body (@{p_receipt=$receipt} | ConvertTo-Json -Depth 8 -Compress) | Out-Null
$filter = [uri]::EscapeDataString("eq.$($receipt.receipt_id)")
$readback = Invoke-RestMethod -Uri "$base/rest/v1/owned_floor_inference_receipts?receipt_id=$filter&select=*" -Method Get -Headers $headers
if (@($readback).Count -ne 1) { throw "RECEIPT_READBACK_CARDINALITY_MISMATCH" }
$saved = @($readback)[0]
foreach ($key in @("request_id","agent_id","role","provider","model","status","started_at","completed_at","latency_ms","prompt_sha256","output_sha256","host_id")) {
  if ([string]$saved.$key -ne [string]$receipt.$key) { throw "RECEIPT_READBACK_MISMATCH_$key" }
}
if ([int]$saved.inference_count -ne 1) { throw "RECEIPT_COUNT_MISMATCH" }
$patchHeaders = $headers.Clone()
$patchHeaders["Prefer"] = "return=minimal"
Invoke-RestMethod -Uri "$base/rest/v1/owned_floor_inference_receipts?receipt_id=$filter" -Method Patch -Headers $patchHeaders -Body '{"readback_verified":true}' | Out-Null
$verified = Invoke-RestMethod -Uri "$base/rest/v1/owned_floor_inference_receipts?receipt_id=$filter&select=receipt_id,readback_verified" -Method Get -Headers $headers
if (@($verified).Count -ne 1 -or -not [bool](@($verified)[0].readback_verified)) { throw "RECEIPT_FINAL_READBACK_FAILED" }
$receipt.readback_verified = $true
$receiptJson = $receipt | ConvertTo-Json -Depth 8
$receiptDirectory = Split-Path -Parent ([System.IO.Path]::GetFullPath($ReceiptPath))
$tempPath = Join-Path $receiptDirectory ([System.IO.Path]::GetRandomFileName())
try {
  Set-Content -LiteralPath $tempPath -Value $receiptJson -Encoding UTF8
  Move-Item -LiteralPath $tempPath -Destination $ReceiptPath -Force
} finally {
  if (Test-Path -LiteralPath $tempPath) { Remove-Item -LiteralPath $tempPath -Force }
}
[pscustomobject]@{receipt_id=$receipt.receipt_id;readback_verified=$true;inference_count=1;secret_values_emitted=$false} | ConvertTo-Json -Compress
