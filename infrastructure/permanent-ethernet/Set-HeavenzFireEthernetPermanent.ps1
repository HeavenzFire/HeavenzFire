<#
.SYNOPSIS Audit-first Ethernet configuration for a Windows 11 infrastructure host.
.DESCRIPTION Default execution is read-only. -Apply backs up state first. -SetPrivate is opt-in.
  Prefer router DHCP reservation. This script never opens firewall ports or configures WAN forwarding.
#>
[CmdletBinding()]
param([switch]$Apply,[switch]$SetPrivate,[string]$StaticIP,[ValidateRange(1,32)][int]$PrefixLength=24)
$ErrorActionPreference='Stop'
function Get-SubnetNetwork([System.Net.IPAddress]$Address,[int]$Prefix) {
  $b=$Address.GetAddressBytes(); if($b.Length -ne 4){throw 'StaticIP must be IPv4.'}
  $m=[byte[]]::new(4)
  for($i=0;$i -lt 4;$i++){ $r=$Prefix-($i*8); $m[$i]=if($r -ge 8){255}elseif($r -le 0){0}else{[int](256-[math]::Pow(2,8-$r))} }
  $n=[byte[]]::new(4); for($i=0;$i -lt 4;$i++){$n[$i]=$b[$i] -band $m[$i]}
  return [System.Net.IPAddress]::new($n)
}
function Assert-StaticAddress([string]$Address,[int]$Prefix,[string]$Gateway,[string]$CurrentAddress) {
  $candidate=[System.Net.IPAddress]::Parse($Address)
  if($candidate.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork){throw 'StaticIP must be IPv4.'}
  if($candidate.Equals([System.Net.IPAddress]::Any) -or $candidate.Equals([System.Net.IPAddress]::Loopback)){throw 'StaticIP cannot be unspecified or loopback.'}
  if($Prefix -lt 1 -or $Prefix -gt 30){throw 'StaticIP PrefixLength must be 1..30.'}
  if(-not $Gateway){throw 'StaticIP requires a detected IPv4 gateway.'}
  $gw=[System.Net.IPAddress]::Parse($Gateway)
  if(-not ((Get-SubnetNetwork $candidate $Prefix).Equals((Get-SubnetNetwork $gw $Prefix)))){throw 'StaticIP and gateway are not in the same prefix.'}
  if($candidate.Equals($gw)){throw 'StaticIP equals the gateway.'}
  if($CurrentAddress -and $candidate.ToString() -eq $CurrentAddress){return}
  if(Test-Connection -ComputerName $Address -Count 2 -Quiet -ErrorAction SilentlyContinue){throw "StaticIP $Address responds to ping. Refusing possible address conflict."}
  Write-Warning 'A failed ping does NOT prove an address is unused. Use a router reservation instead.'
}
$physical=@(Get-NetAdapter -Physical | Where-Object Status -eq 'Up')
$ethCandidates=@($physical | Where-Object {
  $_.NdisPhysicalMedium -in 14,15 -or ($_.InterfaceDescription -notmatch 'Wi-?Fi|Wireless|802\.11|Bluetooth' -and $_.Name -notmatch 'Wi-?Fi|Wireless')
})
$eth=$ethCandidates | Sort-Object LinkSpeed -Descending | Select-Object -First 1
if(-not $eth){Write-Host 'NO WIRED LINK UP.';Get-NetAdapter -Physical | Format-Table Name,Status,LinkSpeed,InterfaceDescription -AutoSize;exit 1}
$wifi=$physical | Where-Object {$_.NdisPhysicalMedium -eq 9 -or $_.InterfaceDescription -match 'Wi-?Fi|Wireless|802\.11'} | Select-Object -First 1
$ipcfg=Get-NetIPConfiguration -InterfaceIndex $eth.ifIndex
$ipv4=$ipcfg.IPv4Address | Select-Object -First 1
$gateway=$ipcfg.IPv4DefaultGateway.NextHop | Select-Object -First 1
$dns=@($ipcfg.DNSServer | Where-Object AddressFamily -eq 2 | ForEach-Object ServerAddresses)
$profile=Get-NetConnectionProfile -InterfaceIndex $eth.ifIndex -ErrorAction SilentlyContinue | Select-Object -First 1
$iface4=Get-NetIPInterface -InterfaceIndex $eth.ifIndex -AddressFamily IPv4
$iface6=Get-NetIPInterface -InterfaceIndex $eth.ifIndex -AddressFamily IPv6
Write-Host '=== ETHERNET AUDIT (read-only unless -Apply) ==='
Write-Host ("Adapter: {0} ({1})" -f $eth.Name,$eth.InterfaceDescription)
Write-Host ("Link: {0}; MAC: {1}" -f $eth.LinkSpeed,$eth.MacAddress)
Write-Host ("IPv4: {0}/{1}; DHCP: {2}" -f $ipv4.IPAddress,$ipv4.PrefixLength,$iface4.Dhcp)
Write-Host ("Gateway: {0}; DNS: {1}" -f $gateway,($dns -join ', '))
Write-Host ("Profile: {0}; Metrics IPv4={1}, IPv6={2}" -f $profile.NetworkCategory,$iface4.InterfaceMetric,$iface6.InterfaceMetric)
if($wifi){Write-Host ("Wi-Fi: {0} [{1}]" -f $wifi.Name,$wifi.Status)}
Write-Host ("Router reservation MAC: {0}" -f $eth.MacAddress)
foreach($target in @($gateway,'1.1.1.1')){if($target){$ok=Test-Connection $target -Count 2 -Quiet -ErrorAction SilentlyContinue;Write-Host ("Ping {0}: {1}" -f $target,$(if($ok){'OK'}else{'FAIL'}))}}
Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric | ForEach-Object {Write-Host ("IPv4 route via {0}, ifIndex {1}, routeMetric {2}" -f $_.NextHop,$_.InterfaceIndex,$_.RouteMetric)}
Get-NetRoute -DestinationPrefix '::/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric | ForEach-Object {Write-Host ("IPv6 route via {0}, ifIndex {1}, routeMetric {2}" -f $_.NextHop,$_.InterfaceIndex,$_.RouteMetric)}
$firewallAuditComplete=$true
try{$inbound=@(Get-NetFirewallRule -Direction Inbound -Enabled True -Action Allow | Where-Object {$_.Profile -match 'Private|Any'});Write-Host ("Enabled inbound Allow rules Private/Any: {0}" -f $inbound.Count);$inbound | Select-Object -First 20 | ForEach-Object {Write-Host (" rule: {0} [{1}]" -f $_.DisplayName,$_.Profile)}}catch{$firewallAuditComplete=$false;Write-Warning "Firewall audit incomplete: $($_.Exception.Message)"}
$loopbackSafe=$true
foreach($port in 8765,11434){
  $listeners=@(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
  if(-not $listeners){Write-Host ("Port " + $port + ": not listening")}
  foreach($listener in $listeners){$ok=$listener.LocalAddress -in '127.0.0.1','::1';if(-not $ok){$loopbackSafe=$false};Write-Host ("Port {0}: {1} [{2}]" -f $port,$listener.LocalAddress,$(if($ok){'LOOPBACK OK'}else{'EXPOSED - STOP'}))}
}
if(-not $Apply){Write-Host 'AUDIT ONLY: nothing changed.';if(-not $loopbackSafe){Write-Host 'WARNING: protected service binding is not loopback-only.'};exit 0}
$admin=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if(-not $admin){throw '-Apply requires elevated Administrator PowerShell.'}
if(-not $firewallAuditComplete){throw 'Refusing -Apply: inbound firewall audit incomplete.'}
if(-not $loopbackSafe){throw 'Refusing -Apply: port 8765 or 11434 has a non-loopback listener.'}
if($SetPrivate -and -not $profile){throw 'Cannot identify Ethernet network profile; refusing -SetPrivate.'}
if($StaticIP){Assert-StaticAddress $StaticIP $PrefixLength $gateway $ipv4.IPAddress}
$stamp=Get-Date -Format 'yyyyMMdd-HHmmss';$backup=Join-Path $PSScriptRoot "ethernet-backup-$stamp.json"
$addresses=@(Get-NetIPAddress -InterfaceIndex $eth.ifIndex -ErrorAction SilentlyContinue | Select-Object AddressFamily,IPAddress,PrefixLength,PrefixOrigin,SuffixOrigin,Type,SkipAsSource)
$dnsAll=Get-DnsClientServerAddress -InterfaceIndex $eth.ifIndex -ErrorAction SilentlyContinue | Select-Object AddressFamily,ServerAddresses
$adapterPropertiesBefore=@(Get-NetAdapterAdvancedProperty -Name $eth.Name -ErrorAction SilentlyContinue | Select-Object DisplayName,DisplayValue,RegistryKeyword,RegistryValue)
$powerExport=Join-Path $PSScriptRoot "power-backup-$stamp.pow"
& powercfg /export $powerExport SCHEME_CURRENT
if($LASTEXITCODE -ne 0 -or -not(Test-Path -LiteralPath $powerExport)){throw 'Active power scheme export failed; no configuration changes made.'}
$backupObject=[ordered]@{
 schema=1;created=(Get-Date).ToString('o')
 adapter=[ordered]@{name=$eth.Name;ifIndex=$eth.ifIndex;description=$eth.InterfaceDescription;mac=$eth.MacAddress}
 addresses=$addresses;dns=$dnsAll;adapterAdvancedProperties=$adapterPropertiesBefore;powerSchemeExport=$powerExport
 interface=@(Get-NetIPInterface -InterfaceIndex $eth.ifIndex | Select-Object AddressFamily,Dhcp,AutomaticMetric,InterfaceMetric,ConnectionState)
 wifiInterface=if($wifi){@(Get-NetIPInterface -InterfaceIndex $wifi.ifIndex | Select-Object AddressFamily,Dhcp,AutomaticMetric,InterfaceMetric,ConnectionState)}else{@()}
 profile=$profile.NetworkCategory
 powerScheme=(powercfg /getactivescheme | Out-String).Trim()
 powerQuery=(powercfg /query SCHEME_CURRENT SUB_SLEEP | Out-String)
}
$backupObject | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $backup -Encoding UTF8
if(-not(Test-Path -LiteralPath $backup) -or (Get-Item $backup).Length -lt 20){throw 'Backup verification failed; no changes made.'}
Write-Host "Verified backup: $backup"
foreach($family in 'IPv4','IPv6'){
 Set-NetIPInterface -InterfaceIndex $eth.ifIndex -AddressFamily $family -AutomaticMetric Disabled -InterfaceMetric 10
 if($wifi){Set-NetIPInterface -InterfaceIndex $wifi.ifIndex -AddressFamily $family -AutomaticMetric Disabled -InterfaceMetric 50}
}
Write-Host 'Metrics configured: Ethernet 10; Wi-Fi 50 (IPv4 + IPv6).'
if($SetPrivate -and $profile.NetworkCategory -ne 'Private'){Set-NetConnectionProfile -InterfaceIndex $eth.ifIndex -NetworkCategory Private;Write-Host 'Profile set Private by explicit opt-in.'}
elseif($profile){Write-Host "Profile unchanged: $($profile.NetworkCategory)"}
$properties=$adapterPropertiesBefore
$knobs=@(
 @{Pattern='Energy Efficient Ethernet';Value='Disabled'},
 @{Pattern='Green Ethernet';Value='Disabled'},
 @{Pattern='Selective Suspend';Value='Disabled'},
 @{Pattern='Wake on Magic Packet';Value='Enabled'},
 @{Pattern='Wake on pattern match';Value='Disabled'}
)
foreach($knob in $knobs){
 $property=$properties | Where-Object DisplayName -eq $knob.Pattern | Select-Object -First 1
 if(-not $property){Write-Host "Driver setting not exposed; skipped: $($knob.Pattern)";continue}
 try{Set-NetAdapterAdvancedProperty -Name $eth.Name -DisplayName $property.DisplayName -DisplayValue $knob.Value -NoRestart;Write-Host "Driver setting requested: $($knob.Pattern)=$($knob.Value)"}catch{Write-Warning "Driver setting failed: $($knob.Pattern): $($_.Exception.Message)"}
}
& powercfg /change standby-timeout-ac 0;if($LASTEXITCODE -ne 0){throw 'powercfg failed setting AC standby.'}
& powercfg /change hibernate-timeout-ac 0;if($LASTEXITCODE -ne 0){throw 'powercfg failed setting AC hibernate.'}
& powercfg /change monitor-timeout-ac 15;if($LASTEXITCODE -ne 0){throw 'powercfg failed setting AC monitor timeout.'}
& powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0;if($LASTEXITCODE -ne 0){throw 'powercfg failed setting AC lid action.'}
& powercfg /setactive SCHEME_CURRENT;if($LASTEXITCODE -ne 0){throw 'powercfg failed activating power scheme.'}
if($StaticIP -and $StaticIP -ne $ipv4.IPAddress){
 Set-NetIPInterface -InterfaceIndex $eth.ifIndex -AddressFamily IPv4 -Dhcp Disabled
 New-NetIPAddress -InterfaceIndex $eth.ifIndex -IPAddress $StaticIP -PrefixLength $PrefixLength -DefaultGateway $gateway | Out-Null
 if($dns.Count -gt 0){Set-DnsClientServerAddress -InterfaceIndex $eth.ifIndex -ServerAddresses $dns}
 Write-Host "Static IPv4 configured: $StaticIP/$PrefixLength"
}
Write-Host '=== POST-APPLY VERIFICATION ==='
Get-NetIPConfiguration -InterfaceIndex $eth.ifIndex | Format-List InterfaceAlias,IPv4Address,IPv4DefaultGateway
Get-NetIPInterface -InterfaceIndex $eth.ifIndex | Format-Table AddressFamily,AutomaticMetric,InterfaceMetric
Write-Host "Backup for manual rollback: $backup"
Write-Host 'Reboot and re-run audit before declaring persistence verified.'
