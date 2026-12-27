# Rollback and recovery

**Attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire

Locate the timestamped ethernet-backup-YYYYMMDD-HHMMSS.json beside the script. It contains adapter identity, addresses, DNS, interface metrics, profile and power-query snapshot. Keep it private; do not share the full JSON. Recovery requires local Administrator access.

## Restore DHCP (only if the host was DHCP-managed before)

~~~powershell
$if = Get-NetAdapter -Name '<backup adapter name>'
Set-NetIPInterface -InterfaceIndex $if.ifIndex -AddressFamily IPv4 -Dhcp Enabled
Set-NetIPInterface -InterfaceIndex $if.ifIndex -AddressFamily IPv6 -Dhcp Enabled
Set-DnsClientServerAddress -InterfaceIndex $if.ifIndex -ResetServerAddresses
ipconfig /release
ipconfig /renew
~~~

If prior addressing or DNS was static/custom, restore exact recorded values instead. Inspect Get-NetIPAddress first and remove only an address added by this change; never indiscriminately remove all addresses.

## Restore metrics

For prior automatic metrics:

~~~powershell
Set-NetIPInterface -InterfaceIndex <ifIndex> -AddressFamily IPv4 -AutomaticMetric Enabled
Set-NetIPInterface -InterfaceIndex <ifIndex> -AddressFamily IPv6 -AutomaticMetric Enabled
~~~

Otherwise restore recorded InterfaceMetric with automatic metrics disabled. Repeat for Wi-Fi using its own pre-change values.

## Restore profile

Only if this run changed it:

~~~powershell
Set-NetConnectionProfile -InterfaceIndex <ifIndex> -NetworkCategory <Public-or-Private-from-backup>
~~~

## Restore power and driver state

The script exports the active scheme to the sibling power-backup-*.pow file before changing settings and records that path in the JSON. Restore with powercfg /import <exported-file>, then activate the imported GUID shown by powercfg /list. The JSON also records the Ethernet NIC's pre-change advanced properties (DisplayName, DisplayValue, RegistryKeyword and RegistryValue). Restore only properties that the installed driver still exposes, using the recorded values; do not blindly replay registry values across driver versions.

## Router and VM cleanup

Remove the host reservation only if the host no longer needs that address. Remove guest reservation only after guest is powered off/retired. Keep UPnP disabled and verify no WAN forwarding. DHCP reservation removal does not remove a host static IP; restore host DHCP separately. Use VirtualBox console to repair/disable guest bridging; remove its reservation only after the guest is retired.

This is a manual recovery guide, not an automatic restore utility. Verify every restored setting by reading it back and testing connectivity.
