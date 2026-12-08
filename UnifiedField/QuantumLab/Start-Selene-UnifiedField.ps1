#requires -Version 5.1
$ErrorActionPreference='Stop'
$Root=Split-Path -Parent $MyInvocation.MyCommand.Path
$Server=Join-Path $Root 'Selene-UnifiedField-Server.cjs'
$Node=(Get-Command node.exe -ErrorAction Stop).Source
$Healthy=$false
try{$h=Invoke-RestMethod 'http://127.0.0.1:8801/health' -TimeoutSec 2;$Healthy=($h.ok -eq $true)}catch{}
if(-not $Healthy){Start-Process -FilePath $Node -ArgumentList ('"'+$Server+'"') -WorkingDirectory $Root -WindowStyle Hidden | Out-Null;for($i=0;$i -lt 30 -and -not $Healthy;$i++){Start-Sleep -Milliseconds 250;try{$h=Invoke-RestMethod 'http://127.0.0.1:8801/health' -TimeoutSec 1;$Healthy=($h.ok -eq $true)}catch{}}}
if(-not $Healthy){throw 'Selene Unified Field interface did not start.'}
Start-Process chrome.exe -ArgumentList '--new-tab','http://127.0.0.1:8801/selene'
Write-Output 'SOPHIA Unified Field interface: http://127.0.0.1:8801/selene'
