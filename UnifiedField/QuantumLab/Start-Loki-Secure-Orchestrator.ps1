$ErrorActionPreference = 'Stop'
$root = 'C:\Users\rucke\HeavenzFire\UnifiedField\HeavenzFire\UnifiedField\QuantumLab'
$data = Join-Path $root 'data\loki-secure-orchestrator'
New-Item -ItemType Directory -Path $data -Force | Out-Null
$port = 18815
if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) { throw "Secure orchestrator port $port is already in use." }

Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class HeavenzFireDpapi {
  [StructLayout(LayoutKind.Sequential)]
  private struct DATA_BLOB { public int cbData; public IntPtr pbData; }
  [DllImport("Crypt32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
  private static extern bool CryptProtectData(ref DATA_BLOB input, string description, IntPtr entropy, IntPtr reserved, IntPtr prompt, int flags, out DATA_BLOB output);
  [DllImport("Crypt32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
  private static extern bool CryptUnprotectData(ref DATA_BLOB input, out IntPtr description, IntPtr entropy, IntPtr reserved, IntPtr prompt, int flags, out DATA_BLOB output);
  [DllImport("Kernel32.dll", SetLastError=true)]
  private static extern IntPtr LocalFree(IntPtr memory);
  private static DATA_BLOB Input(byte[] bytes) {
    DATA_BLOB blob = new DATA_BLOB(); blob.cbData = bytes.Length; blob.pbData = Marshal.AllocHGlobal(bytes.Length);
    Marshal.Copy(bytes, 0, blob.pbData, bytes.Length); return blob;
  }
  public static byte[] Protect(byte[] clear) {
    DATA_BLOB input = Input(clear), output;
    try {
      if (!CryptProtectData(ref input, "HeavenzFire local orchestrator secret", IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, 0, out output))
        throw new Win32Exception(Marshal.GetLastWin32Error());
      try { byte[] result = new byte[output.cbData]; Marshal.Copy(output.pbData, result, 0, output.cbData); return result; }
      finally { LocalFree(output.pbData); }
    } finally { Marshal.FreeHGlobal(input.pbData); }
  }
  public static byte[] Unprotect(byte[] encrypted) {
    DATA_BLOB input = Input(encrypted), output; IntPtr description = IntPtr.Zero;
    try {
      if (!CryptUnprotectData(ref input, out description, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, 0, out output))
        throw new Win32Exception(Marshal.GetLastWin32Error());
      try { byte[] result = new byte[output.cbData]; Marshal.Copy(output.pbData, result, 0, output.cbData); return result; }
      finally { LocalFree(output.pbData); if (description != IntPtr.Zero) LocalFree(description); }
    } finally { Marshal.FreeHGlobal(input.pbData); }
  }
}
'@

function Get-DpapiSecret([string]$Path) {
  if (Test-Path -LiteralPath $Path) {
    $cipher = [Convert]::FromBase64String((Get-Content -LiteralPath $Path -Raw).Trim())
    return [Text.Encoding]::UTF8.GetString([HeavenzFireDpapi]::Unprotect($cipher))
  }
  $bytes = New-Object byte[] 48
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes); $rng.Dispose()
  $plain = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
  [Array]::Clear($bytes, 0, $bytes.Length)
  $cipher = [HeavenzFireDpapi]::Protect([Text.Encoding]::UTF8.GetBytes($plain))
  [Convert]::ToBase64String($cipher) | Set-Content -LiteralPath $Path -Encoding ascii
  [Array]::Clear($cipher, 0, $cipher.Length)
  return $plain
}

$apiToken = Get-DpapiSecret (Join-Path $data 'api-token.dpapi')
$approvalKey = Get-DpapiSecret (Join-Path $data 'approval-hmac-key.dpapi')
$env:HF_ORCHESTRATOR_API_TOKEN = $apiToken
$env:HF_ORCHESTRATOR_APPROVAL_HMAC_KEY = $approvalKey
$env:HF_ORCHESTRATOR_PORT = [string]$port
$env:HF_ORCHESTRATOR_MIN_FREE_MEMORY_BYTES = '2147483648'
$env:HF_TASK_LEDGER_PATH = Join-Path $data 'tasks.jsonl'
$proc = $null
try {
  $proc = Start-Process -FilePath 'node.exe' -ArgumentList @((Join-Path $root 'loki-secure-orchestrator.cjs')) -PassThru -WindowStyle Hidden
  $ready = $false
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 150
    if ($proc.HasExited) { throw 'Secure orchestrator exited during startup.' }
    try {
      $health = Invoke-RestMethod -Uri "http://127.0.0.1:$port/health" -TimeoutSec 2
      if ($health.ok -and $health.authRequired -and $health.approvalScheme -eq 'HMAC-SHA256-v1') { $ready = $true; break }
    } catch {}
  }
  if (-not $ready) { throw 'Secure orchestrator health/auth check failed.' }
  $unauthorizedBlocked = $false
  try { Invoke-WebRequest -Uri "http://127.0.0.1:$port/api/tasks" -TimeoutSec 2 -UseBasicParsing | Out-Null }
  catch { if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) { $unauthorizedBlocked = $true } }
  if (-not $unauthorizedBlocked) { throw 'Unauthenticated task API request was not rejected with HTTP 401.' }
  [ordered]@{
    startedAt = (Get-Date).ToUniversalTime().ToString('o')
    pid = $proc.Id
    port = $port
    status = 'healthy_authenticated'
    approvalScheme = 'HMAC-SHA256-v1'
    minimumFreeMemoryBytes = 2147483648
    dataDirectory = $data
    secretsProtectedBy = 'Windows DPAPI current-user scope'
  } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $data 'service-state.json') -Encoding utf8
  Write-Output 'SECURE_ORCHESTRATOR=HEALTHY'
  Write-Output "Endpoint: http://127.0.0.1:$port"
  Write-Output 'Caller authentication: required'
  Write-Output 'Human approval: HMAC-SHA256, timestamp-bounded, nonce replay-protected'
  Write-Output 'Execution memory gate: 2 GiB free physical memory'
  Write-Output 'Secrets: DPAPI-protected; values are not printed.'
} catch {
  if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
  throw
} finally {
  foreach ($name in @('HF_ORCHESTRATOR_API_TOKEN','HF_ORCHESTRATOR_APPROVAL_HMAC_KEY','HF_ORCHESTRATOR_PORT','HF_ORCHESTRATOR_MIN_FREE_MEMORY_BYTES','HF_TASK_LEDGER_PATH')) {
    Remove-Item -Path ("Env:" + $name) -ErrorAction SilentlyContinue
  }
  $apiToken = $null; $approvalKey = $null
}
