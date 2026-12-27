# Verification evidence packet

**Attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire  
**Rule:** measured output only. A plan is not a completed change.

## Step A — baseline

Run:

~~~powershell
.\Set-HeavenzFireEthernetPermanent.ps1
~~~

Paste exact measured values:
- [ ] Adapter Name and InterfaceDescription
- [ ] Status and negotiated LinkSpeed
- [ ] Physical Ethernet MAC
- [ ] IPv4 address/prefix and DHCP state
- [ ] Gateway and DNS
- [ ] IPv4/IPv6 interface metrics and default route rows
- [ ] Gateway ping and 1.1.1.1 ping (ICMP may be filtered)
- [ ] Enabled inbound Allow rule count/names
- [ ] TCP 8765/11434 LocalAddress rows

**PASS:** one unambiguous physical wired NIC Up; measured IP/gateway; protected ports absent or loopback-only; inbound audit complete.  
**FAIL:** no link, ambiguous NIC, incomplete firewall audit, unknown route, or non-loopback protected listener.

## Step B — router

Paste reservation MAC (may redact all but last 3 octets), reserved IP, observed host lease, UPnP disabled confirmation, and no-WAN-forwarding confirmation.

**PASS:** reservation MAC matches physical Ethernet MAC and host lease observed.  
**FAIL:** mismatch, conflicting lease, UPnP on, or unapproved forwarding.

## Step C — apply and reboot

Paste exact command; backup path and non-empty-file confirmation (not full JSON); Ethernet/Wi-Fi IPv4+IPv6 metrics; profile; driver settings changed/skipped; powercfg outcomes; reboot timestamp; post-reboot speed/MAC/IP/gateway/routes; gateway ping and TCP 443; protected listener addresses.

**PASS:** backup verified; metrics read back; link/address/route persist; protected listeners remain loopback-only.  
**FAIL:** critical error, missing backup, unexpected address, wrong route preference or exposed listener.

## Step D — failover

Paste Wi-Fi-only route/connectivity with Ethernet disconnected, then Ethernet route/connectivity after reconnection.

**PASS:** Wi-Fi works as fallback; Ethernet regains preference.  
**FAIL:** neither path works or Ethernet does not regain preference.

## Step E — VM/Android

Paste VirtualBox version, selected bridged adapter, guest Debian version, guest virtual MAC/reserved IP, SSH listening address/port, guest firewall source CIDR, Android LAN SSH result, and off-LAN failure/no-forwarding evidence.

**PASS:** distinct reserved guest identity; key-only LAN SSH; no WAN exposure.  
**FAIL:** wrong bridge, duplicate IP, password/root SSH enabled or public reachability.

## Privacy

Remove usernames, serials, public IPs, sensitive SSIDs/router identifiers, unrelated routes and all credentials. Never paste private keys, passwords, tokens or full backup JSON. Keep enough detail to verify link speed, adapter, MAC-to-reservation match, IP/gateway (partial redaction acceptable), metrics, test results and listener addresses.
