[CmdletBinding()]
param([int]$IntervalSeconds=30,[switch]$Once)
$ErrorActionPreference='Stop'
$Root=(Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$StateRoot=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Watchdog';$LogFile=Join-Path $StateRoot 'health.jsonl'
New-Item -ItemType Directory -Force -Path $StateRoot | Out-Null
$MutexName='Local\HeavenzFire.SystemWatchdog';$Mutex=$null;$Held=$false;$NextRetry=@{};$Backoff=@{};$LastState=@{};$LowMemoryMode=$false
$ProtectedPorts=@{18888=$true;18889=$true;18990=$true;18797=$true;9876=$true}
$McpLauncher=Join-Path $Root 'UnifiedField\PeerLink\Start-HeavenzFire-MCP.ps1'
$BridgeLauncher=Join-Path $Root 'UnifiedField\PeerLink\Start-HeavenzFire-Bridge.ps1'
$BrowserRoot=Join-Path $Root 'UnifiedField\BrowserPlatform'
$BrowserEntry=Join-Path $BrowserRoot 'server.cjs'
$DotsRoot=Join-Path $Root 'UnifiedField\Dots'
$DotsEntry=Join-Path $DotsRoot 'dots.cjs'
$NodeExe=(Get-Command node -ErrorAction Stop).Source
$BlenderExe='D:\HeavenzFire\Tools\Blender\5.2.5\portable\blender-5.2.5-windows-x64\blender.exe'
$RoseyBlend='C:\Users\rucke\HeavenzFire\UnifiedField\HeavenzFire\UnifiedField\QuantumLab\HeavenzFire-Studio\asset-sources\rosey\Rosey packed.blend'
$BlenderBridge='D:\HeavenzFire\Tools\Blender\heavenzfire_blender_bridge.py'
$ComfyRoot=Join-Path $Root 'UnifiedField\QuantumLab\ComfyUI'
$ComfyPython=Join-Path $ComfyRoot '.venv\Scripts\python.exe'
$OllamaExe=Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
$ImageApp=Join-Path $Root 'heavenzfire-image-app.py';$Python='C:\Users\rucke\miniconda3\python.exe'
$HumanForge=Join-Path $Root 'UnifiedField\QuantumLab\HeavenzFire-Studio\apps\human-forge'
$Npm=(Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
$PowerShellExe=(Get-Command powershell.exe -ErrorAction Stop).Source
function Get-AvatarProcess([string]$ScriptName){
 Get-CimInstance Win32_Process | Where-Object {$_.Name -eq 'python.exe' -and $_.CommandLine -like "*$ScriptName*"} | Select-Object -First 1
}
function Start-AvatarMind([string]$ScriptName){
 if(Get-AvatarProcess $ScriptName){throw "$ScriptName already running"}
 if((Get-FreeRam) -lt 1.5){throw 'Avatar mind launch deferred: free RAM below 1.5 GB'}
 if(-not (Get-Process blender -ErrorAction SilentlyContinue)){throw 'Blender is not running; preserving avatar continuity'}
 if(-not (Get-Listener 9876)){throw 'Blender bridge is not listening'}
 if(-not (Test-LocalHealth 11434 '/api/tags')){throw 'Ollama is not healthy'}
 Start-ProcessSafe $Python @($ScriptName) $Root "Avatar:$ScriptName"
}
function Get-FreeRam{[double](Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB}
function Write-Health([string]$Event,[string]$Target,[string]$State,[hashtable]$Extra=@{}){
 if(Test-Path -LiteralPath $LogFile){if((Get-Item -LiteralPath $LogFile).Length -gt 1048576){$Archive=Join-Path $StateRoot ('health.'+[DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ')+'.jsonl');Move-Item -LiteralPath $LogFile -Destination $Archive}}
 $row=[ordered]@{time=[DateTime]::UtcNow.ToString('o');event=$Event;target=$Target;state=$State;freeRamGB=[math]::Round((Get-FreeRam),2)}
 foreach($k in $Extra.Keys){$row[$k]=$Extra[$k]}
 Add-Content -LiteralPath $LogFile -Value ($row|ConvertTo-Json -Compress -Depth 4) -Encoding UTF8
}
function Get-Listener([int]$Port){Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue|Select-Object -First 1}
function Test-LocalHealth([int]$Port,[string]$Path='/health',[string]$Expected=''){
 try{$x=Invoke-RestMethod -Uri ("http://127.0.0.1:{0}{1}" -f $Port,$Path) -TimeoutSec 2;if($Expected){return ([string]$x.service -eq $Expected)};return $true}catch{return $false}
}
function Set-State([string]$Name,[bool]$Healthy){
 $v=if($Healthy){'UP'}else{'DOWN'}
 if(-not $LastState.ContainsKey($Name) -or $LastState[$Name]-ne $v){$LastState[$Name]=$v;Write-Health 'health-change' $Name $v @{}}
}
function Start-Tracked([string]$Name,[scriptblock]$Action){
 $now=[DateTime]::UtcNow;if($NextRetry.ContainsKey($Name) -and $now -lt $NextRetry[$Name]){return}
 try{& $Action;$Backoff[$Name]=15;$NextRetry[$Name]=$now.AddSeconds(15);Write-Health 'restart-requested' $Name 'STARTED' @{}}
 catch{$delay=if($Backoff.ContainsKey($Name)){[math]::Min(300,[int]$Backoff[$Name]*2)}else{15};$Backoff[$Name]=$delay;$NextRetry[$Name]=$now.AddSeconds($delay);Write-Health 'restart-deferred' $Name 'WAIT' @{retrySeconds=$delay;reason=$_.Exception.Message}}
}
function Start-ProcessSafe([string]$File,[string[]]$Args,[string]$Cwd,[string]$Name){
 if(-not(Test-Path -LiteralPath $File)){throw "$Name executable or entrypoint missing"}
 Start-Process -FilePath $File -ArgumentList $Args -WorkingDirectory $Cwd -WindowStyle Hidden|Out-Null
}
function Start-BrowserPlatform{
 if(Get-Listener 18889){throw 'Browser Platform port occupied; refusing to replace listener'}
 if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*BrowserPlatform*server.cjs*'}){throw 'Browser Platform process is already starting'}
 if(-not(Test-Path -LiteralPath (Join-Path $BrowserRoot 'node_modules\playwright\package.json'))){throw 'Browser Platform Playwright dependency missing; no install or download attempted'}
 $VersionText=& $NodeExe --version
 if($LASTEXITCODE -ne 0){throw 'Node version check failed'}
 $Version=[Version]($VersionText -replace '^v','')
 if($Version -lt [Version]'20.18.0'){throw "Browser Platform requires Node 20.18.0 or newer; found $Version"}
 $ChromiumPath=& $NodeExe -e "process.stdout.write(require('playwright').chromium.executablePath())"
 if($LASTEXITCODE -ne 0 -or -not(Test-Path -LiteralPath $ChromiumPath)){throw 'Playwright Chromium is missing; no browser download attempted'}
 $OldMode=$env:HF_BROWSER_MODE;$OldHost=$env:HF_BROWSER_HOST;$OldPort=$env:HF_BROWSER_PORT;$OldToken=$env:HF_BROWSER_TOKEN
 try{
  $env:HF_BROWSER_MODE='local';$env:HF_BROWSER_HOST='127.0.0.1';$env:HF_BROWSER_PORT='18889';$env:HF_BROWSER_TOKEN=''
  Start-ProcessSafe $NodeExe @($BrowserEntry) $BrowserRoot 'Browser Platform'
 }finally{
  $env:HF_BROWSER_MODE=$OldMode;$env:HF_BROWSER_HOST=$OldHost;$env:HF_BROWSER_PORT=$OldPort;$env:HF_BROWSER_TOKEN=$OldToken
 }
}
function Get-DotsWorkerEnabled{
 if($env:HF_DOTS_PEERLINK_WORKER -eq 'true'){return $true}
 if($env:HF_DOTS_PEERLINK_WORKER -eq 'false'){return $false}
 $ConfigFile=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\worker-config.json'
 if(-not(Test-Path -LiteralPath $ConfigFile)){return $false}
 $Config=Get-Content -LiteralPath $ConfigFile -Raw | ConvertFrom-Json
 return ($Config.peerlinkWorkerEnabled -eq $true)
}
function Start-Dots{
 if(Get-Listener 18799){throw 'Dots API port occupied; refusing to replace listener'}
 $OldToken=$env:HF_DOTS_TOKEN
 $OldHost=$env:HF_DOTS_HOST;$OldPort=$env:HF_DOTS_PORT;$OldKey=$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE;$OldJournal=$env:HF_DOTS_JOURNAL
 $OldPeerUrl=$env:HF_PEERLINK_URL;$OldPeerToken=$env:HF_PEERLINK_TOKEN
 $PeerToken=$null
 try{
  $DotsTokenFile=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\dots-token.dpapi'
  if(Test-Path -LiteralPath $DotsTokenFile){
   Add-Type -AssemblyName System.Security
   $DotsCipher=[Convert]::FromBase64String((Get-Content -LiteralPath $DotsTokenFile -Raw).Trim())
   try{$DotsPlain=[Security.Cryptography.ProtectedData]::Unprotect($DotsCipher,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);try{$PersistedDotsToken=[Text.Encoding]::UTF8.GetString($DotsPlain)}finally{[Array]::Clear($DotsPlain,0,$DotsPlain.Length)}}finally{[Array]::Clear($DotsCipher,0,$DotsCipher.Length)}
   if($OldToken -and $OldToken -cne $PersistedDotsToken){throw 'Dots environment token conflicts with DPAPI token; neither credential was changed'}
   if(-not $env:HF_DOTS_TOKEN){$env:HF_DOTS_TOKEN=$PersistedDotsToken}
   $PersistedDotsToken=$null
  }
  if(-not $env:HF_DOTS_TOKEN -or $env:HF_DOTS_TOKEN.Length -lt 32 -or $env:HF_DOTS_TOKEN -notmatch '^[A-Za-z0-9._~-]+  $OwnerKey=$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE
  if(-not $OwnerKey){$OwnerKey=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\owner-keys\dots-owner-ed25519-public.pem'}
  if(-not(Test-Path -LiteralPath $OwnerKey)){throw 'Dots owner public key is missing; no keypair was generated'}
  $JournalRoot=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\state'
  New-Item -ItemType Directory -Path $JournalRoot -Force | Out-Null
  $env:HF_DOTS_HOST='127.0.0.1';$env:HF_DOTS_PORT='18799';$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE=$OwnerKey
  $env:HF_DOTS_JOURNAL=Join-Path $JournalRoot 'dots-events.jsonl'
  $DotsWorkerEnabled=Get-DotsWorkerEnabled
  if($DotsWorkerEnabled){
   if(-not (Test-LocalHealth 18990 '/health' 'heavenzfire-peerlink-hub')){throw 'Dots PeerLink worker is enabled but PeerLink hub is not healthy'}
   $PeerTokenFile=Join-Path $env:LOCALAPPDATA 'HeavenzFire\state\peerlink-token.dpapi'
   if(-not(Test-Path -LiteralPath $PeerTokenFile)){throw 'Dots PeerLink worker is enabled but the persisted PeerLink credential is missing'}
   Add-Type -AssemblyName System.Security
   $Cipher=[Convert]::FromBase64String((Get-Content -LiteralPath $PeerTokenFile -Raw).Trim())
   try{$Plain=[Security.Cryptography.ProtectedData]::Unprotect($Cipher,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);try{$PeerToken=[Text.Encoding]::UTF8.GetString($Plain)}finally{[Array]::Clear($Plain,0,$Plain.Length)}}finally{[Array]::Clear($Cipher,0,$Cipher.Length)}
   if(-not $PeerToken -or $PeerToken.Length -lt 40){throw 'Persisted PeerLink credential is invalid; no replacement was created'}
   $env:HF_PEERLINK_URL='http://127.0.0.1:18990';$env:HF_PEERLINK_TOKEN=$PeerToken
  }
  Start-ProcessSafe $NodeExe @($DotsEntry) $DotsRoot 'Dots API'
 }finally{
  $env:HF_DOTS_TOKEN=$OldToken;$env:HF_DOTS_HOST=$OldHost;$env:HF_DOTS_PORT=$OldPort;$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE=$OldKey;$env:HF_DOTS_JOURNAL=$OldJournal
  $env:HF_PEERLINK_URL=$OldPeerUrl;$env:HF_PEERLINK_TOKEN=$OldPeerToken;$PeerToken=$null
 }
}
function Start-Mcp{if(Get-Listener 18888){throw 'MCP port occupied; refusing to replace listener'};if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*heavenzfire-mcp.cjs*'}){throw 'MCP process is already starting'};Start-ProcessSafe $PowerShellExe @('-NoProfile','-ExecutionPolicy','Bypass','-File',$McpLauncher) $Root 'MCP'}
function Start-BridgePair{if((Get-Listener 18990) -or (Get-Listener 18797)){throw 'PeerLink/orchestrator partial state; refusing unsafe paired restart'};if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*peerlink-windows.cjs*' -or $_.CommandLine -like '*orchestrator.cjs*'}){throw 'PeerLink/orchestrator process is already starting'};Start-ProcessSafe $PowerShellExe @('-NoProfile','-ExecutionPolicy','Bypass','-File',$BridgeLauncher) $Root 'PeerLink+Orchestrator'}
function Start-Blender{if(Get-Process blender -ErrorAction SilentlyContinue){throw 'Blender process exists; refusing duplicate launch'};if(Get-Listener 9876){throw 'Blender bridge port already occupied'};Start-ProcessSafe $BlenderExe @($RoseyBlend,'--python',$BlenderBridge) (Split-Path $BlenderExe) 'Blender'}
function Start-Comfy{if(Get-Listener 8188){throw 'ComfyUI port occupied'};if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*ComfyUI*main.py*'}){throw 'ComfyUI process is already starting'};Start-ProcessSafe $ComfyPython @('main.py','--listen','127.0.0.1','--port','8188','--lowvram') $ComfyRoot 'ComfyUI'}
function Start-Ollama{if(Get-Process ollama -ErrorAction SilentlyContinue){throw 'Ollama process is already running'};if(Get-Listener 11434){throw 'Ollama port occupied'};Start-ProcessSafe $OllamaExe @('serve') (Split-Path $OllamaExe) 'Ollama'}
function Start-ImageApp{if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*heavenzfire-image-app.py*'}){throw 'Image App process is already starting'};if(-not(Test-LocalHealth 8188 '/system_stats')){throw 'ComfyUI is not healthy'};Start-ProcessSafe $Python @($ImageApp) $Root 'Image App'}
function Start-HumanForge{if(Get-CimInstance Win32_Process|Where-Object {$_.CommandLine -like '*vite*4173*'}){throw 'Human Forge process is already starting'};if(-not $Npm){throw 'npm.cmd unavailable'};Start-ProcessSafe $env:ComSpec @('/d','/c','npm run dev') $HumanForge 'Human Forge'}
function Invoke-RamGuard{
 $free=Get-FreeRam
 if($free -ge 0.5){return}
 if(-not $script:LowMemoryMode){
  $script:LowMemoryMode=$true
  Write-Health 'ram-guard-enter' 'system' 'LOW_MEMORY' @{action='preserve-running-processes';optionalStarts='deferred'}
 } else {
  Write-Health 'ram-guard-preserve' 'system' 'LOW_MEMORY' @{action='no-processes-terminated';optionalStarts='deferred'}
 }
}
function Invoke-Monitor{
 Invoke-RamGuard;$free=Get-FreeRam;$allowOptional=($free -ge 1.5)
 $mcp=Test-LocalHealth 18888 '/health' 'heavenzfire-mcp';Set-State 'MCP:18888' $mcp
 if(-not $mcp -and -not(Get-Listener 18888)){Start-Tracked 'MCP' {Start-Mcp}}
 $browser=Test-LocalHealth 18889 '/health' 'heavenzfire-browser-platform';Set-State 'BrowserPlatform:18889' $browser
 $dots=Test-LocalHealth 18799 '/health' 'heavenzfire-dots';Set-State 'Dots:18799' $dots
 $dotsOwnerKey=$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE;if(-not $dotsOwnerKey){$dotsOwnerKey=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\owner-keys\dots-owner-ed25519-public.pem'}
 $dotsTokenFile=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\dots-token.dpapi'
 $dotsTokenAvailable=(($env:HF_DOTS_TOKEN -and $env:HF_DOTS_TOKEN.Length -ge 32) -or (Test-Path -LiteralPath $dotsTokenFile))
 $dotsConfigured=($dotsTokenAvailable -and (Test-Path -LiteralPath $dotsOwnerKey))
 if(-not $browser -and -not(Get-Listener 18889) -and $allowOptional){Start-Tracked 'Browser Platform' {Start-BrowserPlatform}}
 $peer=Test-LocalHealth 18990 '/health' 'heavenzfire-peerlink-hub';$orch=Test-LocalHealth 18797 '/health' 'heavenzfire-local-16-agent-orchestrator'
 Set-State 'PeerLink:18990' $peer;Set-State 'Orchestrator:18797' $orch
 if(-not $peer -and -not $orch -and -not(Get-Listener 18990) -and -not(Get-Listener 18797)){Start-Tracked 'PeerLink+Orchestrator' {Start-BridgePair}}
 elseif($peer -xor $orch){Set-State 'PeerLink+Orchestrator-pair' $false}
 if(-not $dots -and -not(Get-Listener 18799) -and $allowOptional -and $dotsConfigured){Start-Tracked 'Dots API' {Start-Dots}}
 elseif(-not $dots -and -not $dotsConfigured){Write-Health 'dots-start-blocked' 'Dots API' 'CREDENTIALS_MISSING' @{action='no_credentials_created';peerlinkWorker=(Get-DotsWorkerEnabled)}}
 $blender=(@(Get-Process blender -ErrorAction SilentlyContinue).Count-gt 0);$bridge=(Get-Listener 9876) -ne $null
 Set-State 'Blender-process' $blender;Set-State 'Blender-bridge:9876' $bridge
 if(-not $blender -and $allowOptional){Start-Tracked 'Blender' {Start-Blender}}
 $ollama=Test-LocalHealth 11434 '/api/tags';Set-State 'Ollama:11434' $ollama
 if(-not $ollama -and $allowOptional -and -not(Get-Listener 11434)){Start-Tracked 'Ollama' {Start-Ollama}}
 $comfy=Test-LocalHealth 8188 '/system_stats';Set-State 'ComfyUI:8188' $comfy
 if(-not $comfy -and $allowOptional -and -not(Get-Listener 8188)){Start-Tracked 'ComfyUI' {Start-Comfy}}
 $image=Test-LocalHealth 8795 '/';Set-State 'Image-App:8795' $image
 if(-not $image -and $allowOptional -and -not(Get-Listener 8795) -and $comfy){Start-Tracked 'Image App' {Start-ImageApp}}
 $forge=Test-LocalHealth 4173 '/';Set-State 'Human-Forge:4173' $forge
 if(-not $forge -and $allowOptional -and -not(Get-Listener 4173)){Start-Tracked 'Human Forge' {Start-HumanForge}}
 $talkMind=Get-AvatarProcess 'avatar_talk.py';$talkUp=($talkMind -ne $null);Set-State 'AvatarTalk:mind' $talkUp
 if(-not $talkUp -and $allowOptional -and $blender -and $bridge -and $ollama){Start-Tracked 'AvatarTalk' {Start-AvatarMind 'avatar_talk.py'}}
 $duoMind=Get-AvatarProcess 'avatar_duo.py';$duoUp=($duoMind -ne $null);Set-State 'AvatarDuo:mind' $duoUp
 if(-not $duoUp -and $allowOptional -and $blender -and $bridge -and $ollama){Start-Tracked 'AvatarDuo' {Start-AvatarMind 'avatar_duo.py'}} if($script:LowMemoryMode -and $free -ge 1.5){$script:LowMemoryMode=$false;Write-Health 'ram-guard-exit' 'system' 'NORMAL' @{}}
  Write-Health 'health-snapshot' 'system' 'RUNNING' @{}
}
try{
 $Mutex=New-Object System.Threading.Mutex($false,$MutexName)
 try{$Held=$Mutex.WaitOne(0)}catch [System.Threading.AbandonedMutexException]{$Held=$true}
 if(-not $Held){exit 0}
 Write-Health 'watchdog-start' 'system' 'RUNNING' @{pid=$PID}
 if($Once){Invoke-Monitor;exit 0}
 while($true){try{Invoke-Monitor}catch{Write-Health 'monitor-cycle-error' 'system' 'DEGRADED' @{reason=$_.Exception.Message}};Start-Sleep -Seconds ([math]::Max(10,$IntervalSeconds))}
}finally{if($Held -and $Mutex){try{$Mutex.ReleaseMutex()}catch{}};if($Mutex){$Mutex.Dispose()}}

){throw 'Dots API token is invalid; no credential was generated'}
  $OwnerKey=$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE
  if(-not $OwnerKey){$OwnerKey=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\owner-keys\dots-owner-ed25519-public.pem'}
  if(-not(Test-Path -LiteralPath $OwnerKey)){throw 'Dots owner public key is missing; no keypair was generated'}
  $JournalRoot=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\state'
  New-Item -ItemType Directory -Path $JournalRoot -Force | Out-Null
  $env:HF_DOTS_HOST='127.0.0.1';$env:HF_DOTS_PORT='18799';$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE=$OwnerKey
  $env:HF_DOTS_JOURNAL=Join-Path $JournalRoot 'dots-events.jsonl'
  if($env:HF_DOTS_PEERLINK_WORKER -eq 'true'){
   if(-not (Test-LocalHealth 18990 '/health' 'heavenzfire-peerlink-hub')){throw 'Dots PeerLink worker is enabled but PeerLink hub is not healthy'}
   $PeerTokenFile=Join-Path $env:LOCALAPPDATA 'HeavenzFire\state\peerlink-token.dpapi'
   if(-not(Test-Path -LiteralPath $PeerTokenFile)){throw 'Dots PeerLink worker is enabled but the persisted PeerLink credential is missing'}
   Add-Type -AssemblyName System.Security
   $Cipher=[Convert]::FromBase64String((Get-Content -LiteralPath $PeerTokenFile -Raw).Trim())
   try{$Plain=[Security.Cryptography.ProtectedData]::Unprotect($Cipher,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);try{$PeerToken=[Text.Encoding]::UTF8.GetString($Plain)}finally{[Array]::Clear($Plain,0,$Plain.Length)}}finally{[Array]::Clear($Cipher,0,$Cipher.Length)}
   if(-not $PeerToken -or $PeerToken.Length -lt 40){throw 'Persisted PeerLink credential is invalid; no replacement was created'}
   $env:HF_PEERLINK_URL='http://127.0.0.1:18990';$env:HF_PEERLINK_TOKEN=$PeerToken
  }
  Start-ProcessSafe $NodeExe @($DotsEntry) $DotsRoot 'Dots API'
 }finally{
  $env:HF_DOTS_TOKEN=$OldToken;$env:HF_DOTS_HOST=$OldHost;$env:HF_DOTS_PORT=$OldPort;$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE=$OldKey;$env:HF_DOTS_JOURNAL=$OldJournal
  $env:HF_PEERLINK_URL=$OldPeerUrl;$env:HF_PEERLINK_TOKEN=$OldPeerToken;$PeerToken=$null
 }
}
function Start-Mcp{if(Get-Listener 18888){throw 'MCP port occupied; refusing to replace listener'};if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*heavenzfire-mcp.cjs*'}){throw 'MCP process is already starting'};Start-ProcessSafe $PowerShellExe @('-NoProfile','-ExecutionPolicy','Bypass','-File',$McpLauncher) $Root 'MCP'}
function Start-BridgePair{if((Get-Listener 18990) -or (Get-Listener 18797)){throw 'PeerLink/orchestrator partial state; refusing unsafe paired restart'};if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*peerlink-windows.cjs*' -or $_.CommandLine -like '*orchestrator.cjs*'}){throw 'PeerLink/orchestrator process is already starting'};Start-ProcessSafe $PowerShellExe @('-NoProfile','-ExecutionPolicy','Bypass','-File',$BridgeLauncher) $Root 'PeerLink+Orchestrator'}
function Start-Blender{if(Get-Process blender -ErrorAction SilentlyContinue){throw 'Blender process exists; refusing duplicate launch'};if(Get-Listener 9876){throw 'Blender bridge port already occupied'};Start-ProcessSafe $BlenderExe @($RoseyBlend,'--python',$BlenderBridge) (Split-Path $BlenderExe) 'Blender'}
function Start-Comfy{if(Get-Listener 8188){throw 'ComfyUI port occupied'};if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*ComfyUI*main.py*'}){throw 'ComfyUI process is already starting'};Start-ProcessSafe $ComfyPython @('main.py','--listen','127.0.0.1','--port','8188','--lowvram') $ComfyRoot 'ComfyUI'}
function Start-Ollama{if(Get-Process ollama -ErrorAction SilentlyContinue){throw 'Ollama process is already running'};if(Get-Listener 11434){throw 'Ollama port occupied'};Start-ProcessSafe $OllamaExe @('serve') (Split-Path $OllamaExe) 'Ollama'}
function Start-ImageApp{if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*heavenzfire-image-app.py*'}){throw 'Image App process is already starting'};if(-not(Test-LocalHealth 8188 '/system_stats')){throw 'ComfyUI is not healthy'};Start-ProcessSafe $Python @($ImageApp) $Root 'Image App'}
function Start-HumanForge{if(Get-CimInstance Win32_Process|Where-Object {$_.CommandLine -like '*vite*4173*'}){throw 'Human Forge process is already starting'};if(-not $Npm){throw 'npm.cmd unavailable'};Start-ProcessSafe $env:ComSpec @('/d','/c','npm run dev') $HumanForge 'Human Forge'}
function Invoke-RamGuard{
 $free=Get-FreeRam
 if($free -ge 0.5){return}
 if(-not $script:LowMemoryMode){
  $script:LowMemoryMode=$true
  Write-Health 'ram-guard-enter' 'system' 'LOW_MEMORY' @{action='preserve-running-processes';optionalStarts='deferred'}
 } else {
  Write-Health 'ram-guard-preserve' 'system' 'LOW_MEMORY' @{action='no-processes-terminated';optionalStarts='deferred'}
 }
}
function Invoke-Monitor{
 Invoke-RamGuard;$free=Get-FreeRam;$allowOptional=($free -ge 1.5)
 $mcp=Test-LocalHealth 18888 '/health' 'heavenzfire-mcp';Set-State 'MCP:18888' $mcp
 if(-not $mcp -and -not(Get-Listener 18888)){Start-Tracked 'MCP' {Start-Mcp}}
 $browser=Test-LocalHealth 18889 '/health' 'heavenzfire-browser-platform';Set-State 'BrowserPlatform:18889' $browser
 $dots=Test-LocalHealth 18799 '/health' 'heavenzfire-dots';Set-State 'Dots:18799' $dots
 $dotsOwnerKey=$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE;if(-not $dotsOwnerKey){$dotsOwnerKey=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\owner-keys\dots-owner-ed25519-public.pem'}
 $dotsTokenFile=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\dots-token.dpapi'
 $dotsTokenAvailable=(($env:HF_DOTS_TOKEN -and $env:HF_DOTS_TOKEN.Length -ge 32) -or (Test-Path -LiteralPath $dotsTokenFile))
 $dotsConfigured=($dotsTokenAvailable -and (Test-Path -LiteralPath $dotsOwnerKey))
 if(-not $browser -and -not(Get-Listener 18889) -and $allowOptional){Start-Tracked 'Browser Platform' {Start-BrowserPlatform}}
 $peer=Test-LocalHealth 18990 '/health' 'heavenzfire-peerlink-hub';$orch=Test-LocalHealth 18797 '/health' 'heavenzfire-local-16-agent-orchestrator'
 Set-State 'PeerLink:18990' $peer;Set-State 'Orchestrator:18797' $orch
 if(-not $peer -and -not $orch -and -not(Get-Listener 18990) -and -not(Get-Listener 18797)){Start-Tracked 'PeerLink+Orchestrator' {Start-BridgePair}}
 elseif($peer -xor $orch){Set-State 'PeerLink+Orchestrator-pair' $false}
 if(-not $dots -and -not(Get-Listener 18799) -and $allowOptional -and $dotsConfigured){Start-Tracked 'Dots API' {Start-Dots}}
 elseif(-not $dots -and -not $dotsConfigured){Write-Health 'dots-start-blocked' 'Dots API' 'CREDENTIALS_MISSING' @{action='no_credentials_created';peerlinkWorker=($env:HF_DOTS_PEERLINK_WORKER -eq 'true')}}
 $blender=(@(Get-Process blender -ErrorAction SilentlyContinue).Count-gt 0);$bridge=(Get-Listener 9876) -ne $null
 Set-State 'Blender-process' $blender;Set-State 'Blender-bridge:9876' $bridge
 if(-not $blender -and $allowOptional){Start-Tracked 'Blender' {Start-Blender}}
 $ollama=Test-LocalHealth 11434 '/api/tags';Set-State 'Ollama:11434' $ollama
 if(-not $ollama -and $allowOptional -and -not(Get-Listener 11434)){Start-Tracked 'Ollama' {Start-Ollama}}
 $comfy=Test-LocalHealth 8188 '/system_stats';Set-State 'ComfyUI:8188' $comfy
 if(-not $comfy -and $allowOptional -and -not(Get-Listener 8188)){Start-Tracked 'ComfyUI' {Start-Comfy}}
 $image=Test-LocalHealth 8795 '/';Set-State 'Image-App:8795' $image
 if(-not $image -and $allowOptional -and -not(Get-Listener 8795) -and $comfy){Start-Tracked 'Image App' {Start-ImageApp}}
 $forge=Test-LocalHealth 4173 '/';Set-State 'Human-Forge:4173' $forge
 if(-not $forge -and $allowOptional -and -not(Get-Listener 4173)){Start-Tracked 'Human Forge' {Start-HumanForge}}
 $talkMind=Get-AvatarProcess 'avatar_talk.py';$talkUp=($talkMind -ne $null);Set-State 'AvatarTalk:mind' $talkUp
 if(-not $talkUp -and $allowOptional -and $blender -and $bridge -and $ollama){Start-Tracked 'AvatarTalk' {Start-AvatarMind 'avatar_talk.py'}}
 $duoMind=Get-AvatarProcess 'avatar_duo.py';$duoUp=($duoMind -ne $null);Set-State 'AvatarDuo:mind' $duoUp
 if(-not $duoUp -and $allowOptional -and $blender -and $bridge -and $ollama){Start-Tracked 'AvatarDuo' {Start-AvatarMind 'avatar_duo.py'}} if($script:LowMemoryMode -and $free -ge 1.5){$script:LowMemoryMode=$false;Write-Health 'ram-guard-exit' 'system' 'NORMAL' @{}}
  Write-Health 'health-snapshot' 'system' 'RUNNING' @{}
}
try{
 $Mutex=New-Object System.Threading.Mutex($false,$MutexName)
 try{$Held=$Mutex.WaitOne(0)}catch [System.Threading.AbandonedMutexException]{$Held=$true}
 if(-not $Held){exit 0}
 Write-Health 'watchdog-start' 'system' 'RUNNING' @{pid=$PID}
 if($Once){Invoke-Monitor;exit 0}
 while($true){try{Invoke-Monitor}catch{Write-Health 'monitor-cycle-error' 'system' 'DEGRADED' @{reason=$_.Exception.Message}};Start-Sleep -Seconds ([math]::Max(10,$IntervalSeconds))}
}finally{if($Held -and $Mutex){try{$Mutex.ReleaseMutex()}catch{}};if($Mutex){$Mutex.Dispose()}}

){throw 'Dots API token is invalid; no credential was generated'}
  $OwnerKey=$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE
  if(-not $OwnerKey){$OwnerKey=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\owner-keys\dots-owner-ed25519-public.pem'}
  if(-not(Test-Path -LiteralPath $OwnerKey)){throw 'Dots owner public key is missing; no keypair was generated'}
  $JournalRoot=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\state'
  New-Item -ItemType Directory -Path $JournalRoot -Force | Out-Null
  $env:HF_DOTS_HOST='127.0.0.1';$env:HF_DOTS_PORT='18799';$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE=$OwnerKey
  $env:HF_DOTS_JOURNAL=Join-Path $JournalRoot 'dots-events.jsonl'
  $DotsWorkerEnabled=Get-DotsWorkerEnabled
  if($DotsWorkerEnabled){
   if(-not (Test-LocalHealth 18990 '/health' 'heavenzfire-peerlink-hub')){throw 'Dots PeerLink worker is enabled but PeerLink hub is not healthy'}
   $PeerTokenFile=Join-Path $env:LOCALAPPDATA 'HeavenzFire\state\peerlink-token.dpapi'
   if(-not(Test-Path -LiteralPath $PeerTokenFile)){throw 'Dots PeerLink worker is enabled but the persisted PeerLink credential is missing'}
   Add-Type -AssemblyName System.Security
   $Cipher=[Convert]::FromBase64String((Get-Content -LiteralPath $PeerTokenFile -Raw).Trim())
   try{$Plain=[Security.Cryptography.ProtectedData]::Unprotect($Cipher,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);try{$PeerToken=[Text.Encoding]::UTF8.GetString($Plain)}finally{[Array]::Clear($Plain,0,$Plain.Length)}}finally{[Array]::Clear($Cipher,0,$Cipher.Length)}
   if(-not $PeerToken -or $PeerToken.Length -lt 40){throw 'Persisted PeerLink credential is invalid; no replacement was created'}
   $env:HF_PEERLINK_URL='http://127.0.0.1:18990';$env:HF_PEERLINK_TOKEN=$PeerToken
  }
  Start-ProcessSafe $NodeExe @($DotsEntry) $DotsRoot 'Dots API'
 }finally{
  $env:HF_DOTS_TOKEN=$OldToken;$env:HF_DOTS_HOST=$OldHost;$env:HF_DOTS_PORT=$OldPort;$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE=$OldKey;$env:HF_DOTS_JOURNAL=$OldJournal
  $env:HF_PEERLINK_URL=$OldPeerUrl;$env:HF_PEERLINK_TOKEN=$OldPeerToken;$PeerToken=$null
 }
}
function Start-Mcp{if(Get-Listener 18888){throw 'MCP port occupied; refusing to replace listener'};if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*heavenzfire-mcp.cjs*'}){throw 'MCP process is already starting'};Start-ProcessSafe $PowerShellExe @('-NoProfile','-ExecutionPolicy','Bypass','-File',$McpLauncher) $Root 'MCP'}
function Start-BridgePair{if((Get-Listener 18990) -or (Get-Listener 18797)){throw 'PeerLink/orchestrator partial state; refusing unsafe paired restart'};if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*peerlink-windows.cjs*' -or $_.CommandLine -like '*orchestrator.cjs*'}){throw 'PeerLink/orchestrator process is already starting'};Start-ProcessSafe $PowerShellExe @('-NoProfile','-ExecutionPolicy','Bypass','-File',$BridgeLauncher) $Root 'PeerLink+Orchestrator'}
function Start-Blender{if(Get-Process blender -ErrorAction SilentlyContinue){throw 'Blender process exists; refusing duplicate launch'};if(Get-Listener 9876){throw 'Blender bridge port already occupied'};Start-ProcessSafe $BlenderExe @($RoseyBlend,'--python',$BlenderBridge) (Split-Path $BlenderExe) 'Blender'}
function Start-Comfy{if(Get-Listener 8188){throw 'ComfyUI port occupied'};if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*ComfyUI*main.py*'}){throw 'ComfyUI process is already starting'};Start-ProcessSafe $ComfyPython @('main.py','--listen','127.0.0.1','--port','8188','--lowvram') $ComfyRoot 'ComfyUI'}
function Start-Ollama{if(Get-Process ollama -ErrorAction SilentlyContinue){throw 'Ollama process is already running'};if(Get-Listener 11434){throw 'Ollama port occupied'};Start-ProcessSafe $OllamaExe @('serve') (Split-Path $OllamaExe) 'Ollama'}
function Start-ImageApp{if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*heavenzfire-image-app.py*'}){throw 'Image App process is already starting'};if(-not(Test-LocalHealth 8188 '/system_stats')){throw 'ComfyUI is not healthy'};Start-ProcessSafe $Python @($ImageApp) $Root 'Image App'}
function Start-HumanForge{if(Get-CimInstance Win32_Process|Where-Object {$_.CommandLine -like '*vite*4173*'}){throw 'Human Forge process is already starting'};if(-not $Npm){throw 'npm.cmd unavailable'};Start-ProcessSafe $env:ComSpec @('/d','/c','npm run dev') $HumanForge 'Human Forge'}
function Invoke-RamGuard{
 $free=Get-FreeRam
 if($free -ge 0.5){return}
 if(-not $script:LowMemoryMode){
  $script:LowMemoryMode=$true
  Write-Health 'ram-guard-enter' 'system' 'LOW_MEMORY' @{action='preserve-running-processes';optionalStarts='deferred'}
 } else {
  Write-Health 'ram-guard-preserve' 'system' 'LOW_MEMORY' @{action='no-processes-terminated';optionalStarts='deferred'}
 }
}
function Invoke-Monitor{
 Invoke-RamGuard;$free=Get-FreeRam;$allowOptional=($free -ge 1.5)
 $mcp=Test-LocalHealth 18888 '/health' 'heavenzfire-mcp';Set-State 'MCP:18888' $mcp
 if(-not $mcp -and -not(Get-Listener 18888)){Start-Tracked 'MCP' {Start-Mcp}}
 $browser=Test-LocalHealth 18889 '/health' 'heavenzfire-browser-platform';Set-State 'BrowserPlatform:18889' $browser
 $dots=Test-LocalHealth 18799 '/health' 'heavenzfire-dots';Set-State 'Dots:18799' $dots
 $dotsOwnerKey=$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE;if(-not $dotsOwnerKey){$dotsOwnerKey=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\owner-keys\dots-owner-ed25519-public.pem'}
 $dotsTokenFile=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\dots-token.dpapi'
 $dotsTokenAvailable=(($env:HF_DOTS_TOKEN -and $env:HF_DOTS_TOKEN.Length -ge 32) -or (Test-Path -LiteralPath $dotsTokenFile))
 $dotsConfigured=($dotsTokenAvailable -and (Test-Path -LiteralPath $dotsOwnerKey))
 if(-not $browser -and -not(Get-Listener 18889) -and $allowOptional){Start-Tracked 'Browser Platform' {Start-BrowserPlatform}}
 $peer=Test-LocalHealth 18990 '/health' 'heavenzfire-peerlink-hub';$orch=Test-LocalHealth 18797 '/health' 'heavenzfire-local-16-agent-orchestrator'
 Set-State 'PeerLink:18990' $peer;Set-State 'Orchestrator:18797' $orch
 if(-not $peer -and -not $orch -and -not(Get-Listener 18990) -and -not(Get-Listener 18797)){Start-Tracked 'PeerLink+Orchestrator' {Start-BridgePair}}
 elseif($peer -xor $orch){Set-State 'PeerLink+Orchestrator-pair' $false}
 if(-not $dots -and -not(Get-Listener 18799) -and $allowOptional -and $dotsConfigured){Start-Tracked 'Dots API' {Start-Dots}}
 elseif(-not $dots -and -not $dotsConfigured){Write-Health 'dots-start-blocked' 'Dots API' 'CREDENTIALS_MISSING' @{action='no_credentials_created';peerlinkWorker=(Get-DotsWorkerEnabled)}}
 $blender=(@(Get-Process blender -ErrorAction SilentlyContinue).Count-gt 0);$bridge=(Get-Listener 9876) -ne $null
 Set-State 'Blender-process' $blender;Set-State 'Blender-bridge:9876' $bridge
 if(-not $blender -and $allowOptional){Start-Tracked 'Blender' {Start-Blender}}
 $ollama=Test-LocalHealth 11434 '/api/tags';Set-State 'Ollama:11434' $ollama
 if(-not $ollama -and $allowOptional -and -not(Get-Listener 11434)){Start-Tracked 'Ollama' {Start-Ollama}}
 $comfy=Test-LocalHealth 8188 '/system_stats';Set-State 'ComfyUI:8188' $comfy
 if(-not $comfy -and $allowOptional -and -not(Get-Listener 8188)){Start-Tracked 'ComfyUI' {Start-Comfy}}
 $image=Test-LocalHealth 8795 '/';Set-State 'Image-App:8795' $image
 if(-not $image -and $allowOptional -and -not(Get-Listener 8795) -and $comfy){Start-Tracked 'Image App' {Start-ImageApp}}
 $forge=Test-LocalHealth 4173 '/';Set-State 'Human-Forge:4173' $forge
 if(-not $forge -and $allowOptional -and -not(Get-Listener 4173)){Start-Tracked 'Human Forge' {Start-HumanForge}}
 $talkMind=Get-AvatarProcess 'avatar_talk.py';$talkUp=($talkMind -ne $null);Set-State 'AvatarTalk:mind' $talkUp
 if(-not $talkUp -and $allowOptional -and $blender -and $bridge -and $ollama){Start-Tracked 'AvatarTalk' {Start-AvatarMind 'avatar_talk.py'}}
 $duoMind=Get-AvatarProcess 'avatar_duo.py';$duoUp=($duoMind -ne $null);Set-State 'AvatarDuo:mind' $duoUp
 if(-not $duoUp -and $allowOptional -and $blender -and $bridge -and $ollama){Start-Tracked 'AvatarDuo' {Start-AvatarMind 'avatar_duo.py'}} if($script:LowMemoryMode -and $free -ge 1.5){$script:LowMemoryMode=$false;Write-Health 'ram-guard-exit' 'system' 'NORMAL' @{}}
  Write-Health 'health-snapshot' 'system' 'RUNNING' @{}
}
try{
 $Mutex=New-Object System.Threading.Mutex($false,$MutexName)
 try{$Held=$Mutex.WaitOne(0)}catch [System.Threading.AbandonedMutexException]{$Held=$true}
 if(-not $Held){exit 0}
 Write-Health 'watchdog-start' 'system' 'RUNNING' @{pid=$PID}
 if($Once){Invoke-Monitor;exit 0}
 while($true){try{Invoke-Monitor}catch{Write-Health 'monitor-cycle-error' 'system' 'DEGRADED' @{reason=$_.Exception.Message}};Start-Sleep -Seconds ([math]::Max(10,$IntervalSeconds))}
}finally{if($Held -and $Mutex){try{$Mutex.ReleaseMutex()}catch{}};if($Mutex){$Mutex.Dispose()}}

){throw 'Dots API token is invalid; no credential was generated'}
  $OwnerKey=$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE
  if(-not $OwnerKey){$OwnerKey=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\owner-keys\dots-owner-ed25519-public.pem'}
  if(-not(Test-Path -LiteralPath $OwnerKey)){throw 'Dots owner public key is missing; no keypair was generated'}
  $JournalRoot=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\state'
  New-Item -ItemType Directory -Path $JournalRoot -Force | Out-Null
  $env:HF_DOTS_HOST='127.0.0.1';$env:HF_DOTS_PORT='18799';$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE=$OwnerKey
  $env:HF_DOTS_JOURNAL=Join-Path $JournalRoot 'dots-events.jsonl'
  if($env:HF_DOTS_PEERLINK_WORKER -eq 'true'){
   if(-not (Test-LocalHealth 18990 '/health' 'heavenzfire-peerlink-hub')){throw 'Dots PeerLink worker is enabled but PeerLink hub is not healthy'}
   $PeerTokenFile=Join-Path $env:LOCALAPPDATA 'HeavenzFire\state\peerlink-token.dpapi'
   if(-not(Test-Path -LiteralPath $PeerTokenFile)){throw 'Dots PeerLink worker is enabled but the persisted PeerLink credential is missing'}
   Add-Type -AssemblyName System.Security
   $Cipher=[Convert]::FromBase64String((Get-Content -LiteralPath $PeerTokenFile -Raw).Trim())
   try{$Plain=[Security.Cryptography.ProtectedData]::Unprotect($Cipher,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);try{$PeerToken=[Text.Encoding]::UTF8.GetString($Plain)}finally{[Array]::Clear($Plain,0,$Plain.Length)}}finally{[Array]::Clear($Cipher,0,$Cipher.Length)}
   if(-not $PeerToken -or $PeerToken.Length -lt 40){throw 'Persisted PeerLink credential is invalid; no replacement was created'}
   $env:HF_PEERLINK_URL='http://127.0.0.1:18990';$env:HF_PEERLINK_TOKEN=$PeerToken
  }
  Start-ProcessSafe $NodeExe @($DotsEntry) $DotsRoot 'Dots API'
 }finally{
  $env:HF_DOTS_TOKEN=$OldToken;$env:HF_DOTS_HOST=$OldHost;$env:HF_DOTS_PORT=$OldPort;$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE=$OldKey;$env:HF_DOTS_JOURNAL=$OldJournal
  $env:HF_PEERLINK_URL=$OldPeerUrl;$env:HF_PEERLINK_TOKEN=$OldPeerToken;$PeerToken=$null
 }
}
function Start-Mcp{if(Get-Listener 18888){throw 'MCP port occupied; refusing to replace listener'};if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*heavenzfire-mcp.cjs*'}){throw 'MCP process is already starting'};Start-ProcessSafe $PowerShellExe @('-NoProfile','-ExecutionPolicy','Bypass','-File',$McpLauncher) $Root 'MCP'}
function Start-BridgePair{if((Get-Listener 18990) -or (Get-Listener 18797)){throw 'PeerLink/orchestrator partial state; refusing unsafe paired restart'};if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*peerlink-windows.cjs*' -or $_.CommandLine -like '*orchestrator.cjs*'}){throw 'PeerLink/orchestrator process is already starting'};Start-ProcessSafe $PowerShellExe @('-NoProfile','-ExecutionPolicy','Bypass','-File',$BridgeLauncher) $Root 'PeerLink+Orchestrator'}
function Start-Blender{if(Get-Process blender -ErrorAction SilentlyContinue){throw 'Blender process exists; refusing duplicate launch'};if(Get-Listener 9876){throw 'Blender bridge port already occupied'};Start-ProcessSafe $BlenderExe @($RoseyBlend,'--python',$BlenderBridge) (Split-Path $BlenderExe) 'Blender'}
function Start-Comfy{if(Get-Listener 8188){throw 'ComfyUI port occupied'};if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*ComfyUI*main.py*'}){throw 'ComfyUI process is already starting'};Start-ProcessSafe $ComfyPython @('main.py','--listen','127.0.0.1','--port','8188','--lowvram') $ComfyRoot 'ComfyUI'}
function Start-Ollama{if(Get-Process ollama -ErrorAction SilentlyContinue){throw 'Ollama process is already running'};if(Get-Listener 11434){throw 'Ollama port occupied'};Start-ProcessSafe $OllamaExe @('serve') (Split-Path $OllamaExe) 'Ollama'}
function Start-ImageApp{if(Get-CimInstance Win32_Process|Where-Object{$_.CommandLine -like '*heavenzfire-image-app.py*'}){throw 'Image App process is already starting'};if(-not(Test-LocalHealth 8188 '/system_stats')){throw 'ComfyUI is not healthy'};Start-ProcessSafe $Python @($ImageApp) $Root 'Image App'}
function Start-HumanForge{if(Get-CimInstance Win32_Process|Where-Object {$_.CommandLine -like '*vite*4173*'}){throw 'Human Forge process is already starting'};if(-not $Npm){throw 'npm.cmd unavailable'};Start-ProcessSafe $env:ComSpec @('/d','/c','npm run dev') $HumanForge 'Human Forge'}
function Invoke-RamGuard{
 $free=Get-FreeRam
 if($free -ge 0.5){return}
 if(-not $script:LowMemoryMode){
  $script:LowMemoryMode=$true
  Write-Health 'ram-guard-enter' 'system' 'LOW_MEMORY' @{action='preserve-running-processes';optionalStarts='deferred'}
 } else {
  Write-Health 'ram-guard-preserve' 'system' 'LOW_MEMORY' @{action='no-processes-terminated';optionalStarts='deferred'}
 }
}
function Invoke-Monitor{
 Invoke-RamGuard;$free=Get-FreeRam;$allowOptional=($free -ge 1.5)
 $mcp=Test-LocalHealth 18888 '/health' 'heavenzfire-mcp';Set-State 'MCP:18888' $mcp
 if(-not $mcp -and -not(Get-Listener 18888)){Start-Tracked 'MCP' {Start-Mcp}}
 $browser=Test-LocalHealth 18889 '/health' 'heavenzfire-browser-platform';Set-State 'BrowserPlatform:18889' $browser
 $dots=Test-LocalHealth 18799 '/health' 'heavenzfire-dots';Set-State 'Dots:18799' $dots
 $dotsOwnerKey=$env:HF_DOTS_OWNER_PUBLIC_KEY_FILE;if(-not $dotsOwnerKey){$dotsOwnerKey=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\owner-keys\dots-owner-ed25519-public.pem'}
 $dotsTokenFile=Join-Path $env:LOCALAPPDATA 'HeavenzFire\Dots\dots-token.dpapi'
 $dotsTokenAvailable=(($env:HF_DOTS_TOKEN -and $env:HF_DOTS_TOKEN.Length -ge 32) -or (Test-Path -LiteralPath $dotsTokenFile))
 $dotsConfigured=($dotsTokenAvailable -and (Test-Path -LiteralPath $dotsOwnerKey))
 if(-not $browser -and -not(Get-Listener 18889) -and $allowOptional){Start-Tracked 'Browser Platform' {Start-BrowserPlatform}}
 $peer=Test-LocalHealth 18990 '/health' 'heavenzfire-peerlink-hub';$orch=Test-LocalHealth 18797 '/health' 'heavenzfire-local-16-agent-orchestrator'
 Set-State 'PeerLink:18990' $peer;Set-State 'Orchestrator:18797' $orch
 if(-not $peer -and -not $orch -and -not(Get-Listener 18990) -and -not(Get-Listener 18797)){Start-Tracked 'PeerLink+Orchestrator' {Start-BridgePair}}
 elseif($peer -xor $orch){Set-State 'PeerLink+Orchestrator-pair' $false}
 if(-not $dots -and -not(Get-Listener 18799) -and $allowOptional -and $dotsConfigured){Start-Tracked 'Dots API' {Start-Dots}}
 elseif(-not $dots -and -not $dotsConfigured){Write-Health 'dots-start-blocked' 'Dots API' 'CREDENTIALS_MISSING' @{action='no_credentials_created';peerlinkWorker=($env:HF_DOTS_PEERLINK_WORKER -eq 'true')}}
 $blender=(@(Get-Process blender -ErrorAction SilentlyContinue).Count-gt 0);$bridge=(Get-Listener 9876) -ne $null
 Set-State 'Blender-process' $blender;Set-State 'Blender-bridge:9876' $bridge
 if(-not $blender -and $allowOptional){Start-Tracked 'Blender' {Start-Blender}}
 $ollama=Test-LocalHealth 11434 '/api/tags';Set-State 'Ollama:11434' $ollama
 if(-not $ollama -and $allowOptional -and -not(Get-Listener 11434)){Start-Tracked 'Ollama' {Start-Ollama}}
 $comfy=Test-LocalHealth 8188 '/system_stats';Set-State 'ComfyUI:8188' $comfy
 if(-not $comfy -and $allowOptional -and -not(Get-Listener 8188)){Start-Tracked 'ComfyUI' {Start-Comfy}}
 $image=Test-LocalHealth 8795 '/';Set-State 'Image-App:8795' $image
 if(-not $image -and $allowOptional -and -not(Get-Listener 8795) -and $comfy){Start-Tracked 'Image App' {Start-ImageApp}}
 $forge=Test-LocalHealth 4173 '/';Set-State 'Human-Forge:4173' $forge
 if(-not $forge -and $allowOptional -and -not(Get-Listener 4173)){Start-Tracked 'Human Forge' {Start-HumanForge}}
 $talkMind=Get-AvatarProcess 'avatar_talk.py';$talkUp=($talkMind -ne $null);Set-State 'AvatarTalk:mind' $talkUp
 if(-not $talkUp -and $allowOptional -and $blender -and $bridge -and $ollama){Start-Tracked 'AvatarTalk' {Start-AvatarMind 'avatar_talk.py'}}
 $duoMind=Get-AvatarProcess 'avatar_duo.py';$duoUp=($duoMind -ne $null);Set-State 'AvatarDuo:mind' $duoUp
 if(-not $duoUp -and $allowOptional -and $blender -and $bridge -and $ollama){Start-Tracked 'AvatarDuo' {Start-AvatarMind 'avatar_duo.py'}} if($script:LowMemoryMode -and $free -ge 1.5){$script:LowMemoryMode=$false;Write-Health 'ram-guard-exit' 'system' 'NORMAL' @{}}
  Write-Health 'health-snapshot' 'system' 'RUNNING' @{}
}
try{
 $Mutex=New-Object System.Threading.Mutex($false,$MutexName)
 try{$Held=$Mutex.WaitOne(0)}catch [System.Threading.AbandonedMutexException]{$Held=$true}
 if(-not $Held){exit 0}
 Write-Health 'watchdog-start' 'system' 'RUNNING' @{pid=$PID}
 if($Once){Invoke-Monitor;exit 0}
 while($true){try{Invoke-Monitor}catch{Write-Health 'monitor-cycle-error' 'system' 'DEGRADED' @{reason=$_.Exception.Message}};Start-Sleep -Seconds ([math]::Max(10,$IntervalSeconds))}
}finally{if($Held -and $Mutex){try{$Mutex.ReleaseMutex()}catch{}};if($Mutex){$Mutex.Dispose()}}

