[CmdletBinding()]
param([switch]$Foreground)
$ErrorActionPreference='Stop'
$base=Join-Path $env:LOCALAPPDATA 'HeavenzFire'
$state=Join-Path $base 'state';$logs=Join-Path $base 'logs'
New-Item -ItemType Directory -Force -Path $state,$logs|Out-Null
$entry=Join-Path $PSScriptRoot 'desktop-mcp-server.cjs'
if(-not (Get-Command node -ErrorAction SilentlyContinue)){throw 'Install Node.js 18+ first.'}
$tokenFile=Join-Path $state 'desktop-mcp.token'
if(-not (Test-Path $tokenFile)){
 $bytes=New-Object byte[] 48;$rng=[Security.Cryptography.RandomNumberGenerator]::Create()
 try{$rng.GetBytes($bytes)}finally{$rng.Dispose()}
 [IO.File]::WriteAllText($tokenFile,[Convert]::ToBase64String($bytes),[Text.Encoding]::ASCII)
 [Array]::Clear($bytes,0,$bytes.Length)
}
# Restrict the bearer credential to the current Windows account.
$acl=Get-Acl -LiteralPath $tokenFile
$acl.SetAccessRuleProtection($true,$false)
$acl.Access | ForEach-Object { [void]$acl.RemoveAccessRule($_) }
$rule=New-Object System.Security.AccessControl.FileSystemAccessRule($env:USERNAME,'FullControl','Allow')
$acl.SetAccessRule($rule)
Set-Acl -LiteralPath $tokenFile -AclObject $acl
$env:HF_DESKTOP_MCP_TOKEN=(Get-Content $tokenFile -Raw).Trim()
$env:HF_DESKTOP_ROOTS="$HOME\Downloads;$HOME\Documents;$HOME\Desktop"
if($Foreground){& node $entry;exit $LASTEXITCODE}
$p=Start-Process node -ArgumentList ('"'+$entry+'"') -PassThru -WindowStyle Hidden -WorkingDirectory (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path -RedirectStandardOutput (Join-Path $logs 'desktop-mcp.stdout.log') -RedirectStandardError (Join-Path $logs 'desktop-mcp.stderr.log')
Start-Sleep -Seconds 2
if($p.HasExited){Get-Content (Join-Path $logs 'desktop-mcp.stderr.log') -Tail 20;throw 'HeavenzFire MCP did not start.'}
Write-Host '[RUNNING] HeavenzFire native desktop bridge' -ForegroundColor Green
Write-Host "PID: $($p.Id)"
Write-Host 'Endpoint: http://127.0.0.1:18991/mcp'
Write-Host "Token: $tokenFile (keep private)"
Write-Host "Authorized roots: $env:HF_DESKTOP_ROOTS"
Write-Host 'Loopback only. Remote ChatGPT requires a separately secured HTTPS ingress; do not port-forward this listener.'
