[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$localAppData = $env:LOCALAPPDATA
if (-not $localAppData) { $localAppData = Join-Path $env:USERPROFILE 'AppData\Local' }
$stateRoot = Join-Path $localAppData 'HeavenzFire\Canopy'
$secretRoot = Join-Path $stateRoot 'secrets'
$logRoot = Join-Path $stateRoot 'logs'
$node = (Get-Command node.exe -ErrorAction Stop).Source
$ollama = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
New-Item -ItemType Directory -Force -Path $secretRoot,$logRoot | Out-Null
Start-Transcript -Path (Join-Path $logRoot 'stack-launch.transcript.log') -Append | Out-Null
Add-Type -AssemblyName System.Security

function Get-OrCreateDpapiSecret([string]$Name) {
  $file = Join-Path $secretRoot ($Name + '.dpapi')
  if (Test-Path -LiteralPath $file) {
    $cipher = [System.IO.File]::ReadAllBytes($file)
    $plainBytes = [System.Security.Cryptography.ProtectedData]::Unprotect($cipher,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)
    try { $plain = [System.Text.Encoding]::UTF8.GetString($plainBytes) }
    finally { [Array]::Clear($cipher,0,$cipher.Length); [Array]::Clear($plainBytes,0,$plainBytes.Length) }
    if ($Name -ne 'approval-hmac') { return $plain }
    try {
      $decoded = [Convert]::FromBase64String($plain)
      if ($decoded.Length -eq 32) { [Array]::Clear($decoded,0,$decoded.Length); return $plain }
      [Array]::Clear($decoded,0,$decoded.Length)
    } catch {}
    Remove-Item -LiteralPath $file -Force
    $plain = $null
  }
  $bytes = New-Object byte[] 32
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  if ($Name -eq 'approval-hmac') {
    $plain = [Convert]::ToBase64String($bytes)
  } else {
    $plain = [BitConverter]::ToString($bytes).Replace('-','').ToLowerInvariant()
  }
  [Array]::Clear($bytes,0,$bytes.Length)
  $plainBytes = [System.Text.Encoding]::UTF8.GetBytes($plain)
  $cipher = [System.Security.Cryptography.ProtectedData]::Protect($plainBytes,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)
  try { [System.IO.File]::WriteAllBytes($file,$cipher); return $plain }
  finally {
    [Array]::Clear($plainBytes,0,$plainBytes.Length)
    [Array]::Clear($cipher,0,$cipher.Length)
    $plain = $null
  }
}
function Get-Listener([int]$Port) {
  Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1
}
function Wait-Listener([int]$Port,[int]$TimeoutSeconds = 15) {
  for ($i=0; $i -lt $TimeoutSeconds; $i++) {
    $listener = Get-Listener $Port
    if ($listener) { return $listener }
    Start-Sleep -Seconds 1
  }
  throw "service_did_not_listen_on_$Port"
}
function Start-NodeService([int]$Port,[string]$ScriptPath,[string]$Name) {
  $existing = Get-Listener $Port
  $leaf = Split-Path $ScriptPath -Leaf
  if ($existing) {
    $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$($existing.OwningProcess)"
    if (-not $owner -or $owner.Name -ne 'node.exe' -or ($owner.ExecutablePath -and $owner.ExecutablePath -ne $node) -or ($owner.CommandLine -and $owner.CommandLine -notlike "*$ScriptPath*" -and $owner.CommandLine -notlike "*$leaf*")) {
      throw "port_$($Port)_owned_by_unrecognized_process"
    }
    return [int]$existing.OwningProcess
  }
  $stdout = Join-Path $logRoot ($Name + '.out.log')
  $stderr = Join-Path $logRoot ($Name + '.err.log')
  $arguments = @($ScriptPath)
  if ($Name -in @('canopy','rootkeeper')) { $arguments += '--serve' }
  $p = Start-Process -FilePath $node -ArgumentList $arguments -WorkingDirectory $repoRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
  $listener = Wait-Listener $Port
  if ([int]$listener.OwningProcess -ne $p.Id) {
    $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
    if (-not $owner -or $owner.Name -ne 'node.exe' -or ($owner.ExecutablePath -and $owner.ExecutablePath -ne $node) -or ($owner.CommandLine -and $owner.CommandLine -notlike "*$ScriptPath*" -and $owner.CommandLine -notlike "*$leaf*")) { throw "port_$($Port)_changed_owner_during_start" }
  }
  return [int]$listener.OwningProcess
}

# Secrets are generated once and stored only as Windows DPAPI CurrentUser ciphertext.
$env:HF_PEERLINK_TOKEN = Get-OrCreateDpapiSecret 'peerlink-token'
$env:HF_ORCHESTRATOR_BEARER_TOKEN = Get-OrCreateDpapiSecret 'orchestrator-bearer'
$env:HF_APPROVAL_HMAC_KEY = Get-OrCreateDpapiSecret 'approval-hmac'

# All listeners remain loopback-only. No agent tasks are submitted or executed.
$env:HF_PEERLINK_HOST = '127.0.0.1'
$env:HF_PEERLINK_PORT = '18990'
$env:HF_PEERLINK_JOURNAL = Join-Path $stateRoot 'peerlink-events.jsonl'
$env:HF_ORCHESTRATOR_HOST = '127.0.0.1'
$env:HF_ORCHESTRATOR_PORT = '18797'
$env:HF_ORCHESTRATOR_PROVIDER = 'ollama'
$env:HF_LOCAL_MODEL = 'qwen2.5:0.5b'
$env:HF_OLLAMA_URL = 'http://127.0.0.1:11434'
$env:HF_PEERLINK_URL = 'http://127.0.0.1:18990'
$env:HF_TASK_LEDGER_PATH = Join-Path $stateRoot 'tasks.jsonl'
$env:HF_WORKER_LEASE_LOG_PATH = Join-Path $stateRoot 'worker-leases.jsonl'
$env:HF_CANOPY_STATE_DIR = $stateRoot
$env:HF_CANOPY_PORT = '18992'
$env:HF_CANOPY_INTERVAL_MS = '15000'

if (-not (Get-Listener 11434)) {
  if (-not (Test-Path -LiteralPath $ollama)) { throw 'ollama_executable_not_found' }
  $ollamaLog = Join-Path $logRoot 'ollama.out.log'
  $ollamaErr = Join-Path $logRoot 'ollama.err.log'
  Start-Process -FilePath $ollama -ArgumentList 'serve' -WindowStyle Hidden -RedirectStandardOutput $ollamaLog -RedirectStandardError $ollamaErr | Out-Null
  Wait-Listener 11434 | Out-Null
} else {
  $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$((Get-Listener 11434).OwningProcess)"
  if ($owner.Name -ne 'ollama.exe') { throw 'port_11434_owned_by_unrecognized_process' }
}

$peerlinkScript = Join-Path $PSScriptRoot 'peerlink-launch.cjs'
$orchestratorScript = Join-Path $repoRoot 'UnifiedField\LocalOrchestrator\orchestrator.cjs'
$rootkeeperScript = Join-Path $PSScriptRoot 'rootkeeper.cjs'
$canopyScript = Join-Path $PSScriptRoot 'supervisor.cjs'
$peerlinkPid = Start-NodeService 18990 $peerlinkScript 'peerlink'
$orchestratorPid = Start-NodeService 18797 $orchestratorScript 'orchestrator'
$rootkeeperPid = Start-NodeService 18993 $rootkeeperScript 'rootkeeper'
$canopyPid = Start-NodeService 18992 $canopyScript 'canopy'

$ollamaHealth = Invoke-RestMethod 'http://127.0.0.1:11434/api/tags' -TimeoutSec 8
$peerlinkHealth = Invoke-RestMethod 'http://127.0.0.1:18990/health' -TimeoutSec 5
$orchestratorHealth = Invoke-RestMethod 'http://127.0.0.1:18797/health' -TimeoutSec 8
$rootkeeperHealth = Invoke-RestMethod 'http://127.0.0.1:18993/health' -TimeoutSec 5
$canopyHealth = Invoke-RestMethod 'http://127.0.0.1:18992/health' -TimeoutSec 5
[pscustomobject]@{
  localOnly = $true
  secrets = 'DPAPI CurrentUser ciphertext; plaintext not written to disk'
  ollama = [pscustomobject]@{ state='UP'; modelCount=@($ollamaHealth.models).Count }
  peerlink = [pscustomobject]@{ state=if($peerlinkHealth.ok){'UP'}else{'DOWN'}; pid=$peerlinkPid; peers=$peerlinkHealth.peers_online; queued=$peerlinkHealth.queued_tasks }
  orchestrator = [pscustomobject]@{ state=if($orchestratorHealth.ok){'UP'}else{'DOWN'}; pid=$orchestratorPid; agents=$orchestratorHealth.agentRoles; activeRuns=$orchestratorHealth.activeRuns }
  rootkeeper = [pscustomobject]@{ state=if($rootkeeperHealth.ok){'UP'}else{'DOWN'}; pid=$rootkeeperPid; objects=$rootkeeperHealth.objects; manifestValid=$rootkeeperHealth.manifestValid }
  canopy = [pscustomobject]@{ state=if($canopyHealth.ok){'UP'}else{'DOWN'}; pid=$canopyPid; checkedAt=$canopyHealth.checkedAt; ledgerValid=$canopyHealth.ledgerValid }
} | ConvertTo-Json -Depth 5
Stop-Transcript | Out-Null