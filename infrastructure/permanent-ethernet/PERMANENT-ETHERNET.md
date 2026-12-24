# Permanent Ethernet — Runbook

**Attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire  
**Prepared:** 2026-12-20

## Preconditions

ASUS TUF A17 / Windows 11 reported; exact FA706 variant and NIC are unverified. Connect AC power and keep cooling unobstructed before disabling AC sleep. Connect known-good Cat5e/Cat6 from router LAN to laptop. Do not assume the old 192.168.4.x / 192.168.4.1 snapshot is current.

## 1. Read-only audit

~~~powershell
powershell -ExecutionPolicy Bypass -File .\Set-HeavenzFireEthernetPermanent.ps1
~~~

Record adapter description, status, negotiated speed, MAC, IPv4/prefix, gateway, DNS, IPv4/IPv6 metrics and default routes, inbound Allow rules, listeners 8765/11434. Stop if adapter identity is ambiguous or no wired link is Up.

## 2. Router DHCP reservation

1. Reserve the physical Ethernet MAC reported by audit.
2. Confirm address is within the router's supported reservation range and not in conflict with static assignments.
3. Save reservation; renew lease or reboot; confirm host receives it.
4. Disable UPnP and verify no WAN port-forwarding entries.
5. Prefer DHCP reservation over host static IP.

## 3. Review then apply

Review enabled inbound Allow rules. Private profile can activate additional rules. Resolve broad sharing, remote administration or unexpected inbound rules before profile change. Default apply leaves profile unchanged.

Elevated PowerShell:

~~~powershell
Set-ExecutionPolicy -Scope Process Bypass
.\Set-HeavenzFireEthernetPermanent.ps1 -Apply
~~~

Only after rule review and trust assessment:

~~~powershell
.\Set-HeavenzFireEthernetPermanent.ps1 -Apply -SetPrivate
~~~

Static IPv4 is discouraged. If reservation is unavailable, confirm address with router/IPAM before -StaticIP. A failed ping does not prove an address is unused. Conflict test is a guard, not authoritative IPAM.

## 4. Driver and power review

Inspect identified wired NIC in Device Manager > Network adapters > Properties > Power Management. Change “Allow the computer to turn off this device to save power” only if exposed and understood. Do not force duplex/speed or blindly alter undocumented Advanced properties. WoL depends on NIC, driver, firmware and AC state.

## 5. Reboot and failover tests

After reboot, repeat audit. Verify same MAC/reserved IP, link Up/speed, Ethernet default route, gateway and TCP 443, loopback-only protected services, firewall profile/rules. Disconnect Ethernet to test Wi-Fi failover; reconnect and verify wired preference returns.

## 6. Debian 12 VM

Only after Windows reboot test passes:
1. Minimal Debian 12 guest; on 8 GB host start conservatively (e.g. 2 vCPU / 2 GB RAM) and monitor memory.
2. VirtualBox Adapter 1: Bridged Adapter; select physical Ethernet NIC explicitly.
3. Verify VirtualBox bridged filter driver installed/bound.
4. Record guest virtual MAC and DHCP address; create separate router reservation.
5. Guest firewall permits TCP 2222 only from trusted LAN admin source.
6. Enable SSH public-key auth; disable password auth and root login.
7. From Android on LAN test: ssh -p 2222 USER@GUEST_RESERVED_IP.
8. Confirm no off-LAN access and no WAN forwarding.

Bridged guest is a first-class LAN peer, not isolated from the LAN. Apply least privilege.

## Stop conditions

Ambiguous NIC; backup failure; protected service wildcard/LAN listener; incomplete inbound audit; unreviewed Private profile; uncertain static IP; wrong bridge; unknown UPnP/forwarding state.
