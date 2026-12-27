# Permanent Ethernet Infrastructure

**Attribution:** Zachary Dakota Hulse, a.k.a. HeavenzFire  
**Prepared:** 2026-12-20  
**Status:** implementation package; host state has not been measured or changed.

## Goal and architecture

Make the ASUS TUF A17 a dependable wired infrastructure host. Windows 11 prefers physical Ethernet; Wi-Fi remains failover. A later Debian 12 VM is bridged explicitly to the wired NIC and receives its own router DHCP reservation. UnifiedField (127.0.0.1:8765) and Ollama (127.0.0.1:11434) remain loopback-only.

Trust boundaries:
- Windows host: Ethernet preferred; DHCP reservation preferred over static IP.
- Debian guest: distinct virtual MAC and LAN address; key-only SSH on TCP 2222, LAN-scoped.
- WAN: no port forwarding; UPnP disabled; no public SSH.
- Egress: default-deny is a separate design phase, not implemented here (see EGRESS.md).

## Order of operations

1. Connect Cat5e/Cat6 from router LAN port; verify link.
2. Run Set-HeavenzFireEthernetPermanent.ps1 with no switches (read-only audit).
3. Record NIC identity, speed, MAC, IP/prefix, gateway, DNS, routes, firewall inbound rules and protected listeners.
4. Review inbound rules before considering -SetPrivate.
5. Reserve the physical Ethernet MAC in router DHCP. Do not assume the stale Oct 3 192.168.4.x snapshot is current.
6. Run elevated with -Apply; use -SetPrivate only after rule review. Prefer DHCP reservation; avoid -StaticIP.
7. Reboot and repeat audit; verify link, address, route preference and loopback.
8. Only then install Debian 12 and bridge explicitly to the physical Ethernet NIC; reserve guest MAC separately.
9. Configure key-only SSH on guest port 2222, restricted to trusted LAN.
10. Design and test host and guest egress policy separately.

## Acceptance tests

- Physical Ethernet adapter is Up and negotiated link speed is recorded.
- Physical MAC matches router reservation; DHCP address and gateway are measured.
- Ethernet is preferred; Wi-Fi failover works and Ethernet regains preference.
- Firewall profile and enabled inbound rules are understood.
- Ports 8765/11434 are absent or bound only to 127.0.0.1 / ::1.
- Address, link and route persist after reboot.
- Guest has its own MAC/address; Android LAN SSH works; WAN SSH does not.
- UPnP is off and no WAN forwarding exists.

The script does not open firewall ports or configure router forwarding. Driver knobs may be absent; skipped knobs do not prove power behavior. WoL support must be verified on actual NIC/driver/firmware. Nothing here changes the TUF. See VERIFICATION.md and ROLLBACK.md.
