$ErrorActionPreference = "Stop"
$root = Join-Path (Get-Location) "owned-floor-receipts"
if (-not (Test-Path -LiteralPath $root -PathType Container)) { throw "RECEIPT_DIRECTORY_MISSING" }
$files = @(Get-ChildItem -LiteralPath $root -Filter "*.json" -File)
if ($files.Count -lt 1) { throw "NO_RECEIPTS_TO_SYNC" }
$verified = 0
foreach ($file in $files) {
  $receipt = Get-Content -LiteralPath $file.FullName -Raw | ConvertFrom-Json
  if ($receipt.readback_verified -ne $true) { throw "UNVERIFIED_RECEIPT_PRESENT" }
  if ([int]$receipt.inference_count -ne 1) { throw "INVALID_RECEIPT_COUNT" }
  if ([string]::IsNullOrWhiteSpace([string]$receipt.receipt_id)) { throw "RECEIPT_ID_MISSING" }
  $verified++
}
[pscustomobject]@{ receipt_files=$files.Count; verified_receipts=$verified; raw_prompts_exported=$false; raw_outputs_exported=$false } | ConvertTo-Json -Compress
