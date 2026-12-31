[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$store = Join-Path $env:LOCALAPPDATA 'HeavenzFire\OnlineInference'
$config = Get-Content -Raw -LiteralPath (Join-Path $store 'config.json') | ConvertFrom-Json
$cipher = Get-Content -Raw -LiteralPath (Join-Path $store 'gateway-token.dpapi')
$secure = ConvertTo-SecureString -String $cipher
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try { $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secure.Dispose(); $cipher = $null }
try {
  $headers = @{ Authorization = 'Bearer ' + $token }
  $response = Invoke-RestMethod -Method Get -Uri 'http://127.0.0.1:11830/v1/models' -Headers $headers -TimeoutSec 20
  $match = @($response.data | Where-Object { $_.id -eq $config.model })
  if ($match.Count -ne 1) { throw 'CONFIGURED_MODEL_NOT_VERIFIED' }
  Write-Output 'Provider catalog: verified'
  Write-Output ('Provider: ' + $config.provider)
  Write-Output ('Model: ' + $config.model)
  Write-Output 'Generation request sent: no'
  Write-Output 'Billing: no generation usage incurred by this catalog check'
}
catch {
  if ($_.Exception.Response -and $_.Exception.Response.StatusCode.value__ -eq 409) { throw 'MODEL_ID_NOT_LISTED_BY_PROVIDER' }
  throw ('MODEL_CATALOG_PREFLIGHT_FAILED:' + $_.Exception.Message)
}
finally { $token = $null; $headers = $null }