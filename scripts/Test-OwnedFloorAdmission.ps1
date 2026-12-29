param(
  [int]$MinimumFreeMb = 2048,
  [int]$ExpectedTotalMb = 8192,
  [string]$OllamaBaseUrl = "http://127.0.0.1:11434"
)
$ErrorActionPreference = "Stop"
$os = Get-CimInstance Win32_OperatingSystem
$totalMb = [int][math]::Round($os.TotalVisibleMemorySize / 1024)
$freeMb = [int][math]::Round($os.FreePhysicalMemory / 1024)
$loaded = @()
$ollamaHealthy = $false
try {
  $response = Invoke-RestMethod -Uri "$($OllamaBaseUrl.TrimEnd('/'))/api/ps" -Method Get -TimeoutSec 3
  if ($null -ne $response.models) { $loaded = @($response.models) }
  elseif ($null -ne $response) { $loaded = @($response) }
  $ollamaHealthy = $true
} catch { $ollamaHealthy = $false }
$reasons = @()
if (-not $ollamaHealthy) { $reasons += "OLLAMA_UNAVAILABLE" }
if ($totalMb -lt 6144 -or $totalMb -gt 10240) { $reasons += "HARDWARE_MEMORY_OUT_OF_RANGE" }
if ($freeMb -lt $MinimumFreeMb) { $reasons += "FREE_MEMORY_BELOW_FLOOR" }
if ($loaded.Count -gt 1) { $reasons += "MORE_THAN_ONE_MODEL_LOADED" }
[ordered]@{
  target = "ZDH"
  total_memory_mb = $totalMb
  expected_memory_mb = $ExpectedTotalMb
  free_memory_mb = $freeMb
  minimum_free_mb = $MinimumFreeMb
  ollama_healthy = $ollamaHealthy
  loaded_model_count = $loaded.Count
  max_concurrent_inferences = 1
  queue_enabled = $false
  decision = if ($reasons.Count -eq 0) { "ADMIT" } else { "HOLD" }
  reasons = $reasons
} | ConvertTo-Json -Depth 4
