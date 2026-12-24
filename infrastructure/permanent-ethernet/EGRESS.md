# Egress default-deny — separate design phase

**Status: DESIGN ONLY.** No Windows host or Debian egress policy is implemented by this package.

## Objective and zones

Use explicit outbound allowlists while preserving administration, DNS, DHCP, time and update dependencies. Ethernet metrics, Private profile, bridged mode and UPnP settings do not implement default-deny.

- Windows host: independently scoped outbound policy.
- Debian guest: independent nftables policy; it does not inherit Windows host firewall policy.
- LAN administration: trusted source CIDR only; no public SSH.
- WAN: no port forwarding or UPnP mappings.

## Allowlist inventory before enforcement

| Purpose | Candidate allowance | Discovery required |
|---|---|---|
| DHCP | UDP 68 client / UDP 67 server response, stateful | Actual router/interface |
| DNS | UDP/TCP 53 to selected resolver | Actual router or approved resolver |
| NTP | UDP 123 to approved time source | Windows Time / Debian chrony configuration |
| Windows updates | Required Windows Update endpoints/services | Current Microsoft endpoint guidance; avoid guessed static IPs |
| Debian updates | DNS plus TCP 443 to configured Debian mirror | Actual sources.list and repository signing |
| SSH | Guest TCP 2222 from trusted LAN only | Android/admin source CIDR |
| Local services | Loopback only: 127.0.0.1:8765 and :11434 | Actual process bindings; no LAN allow rule |
| Certificate/status | Only observed required dependencies | Application-specific inventory |

Do not broadly allow Any destinations or all svchost.exe traffic without service-level justification. CDN endpoints change; prefer supported FQDN-aware controls where reliable.

## Enforcement sequence

1. Inventory outbound dependencies during normal operation.
2. Record actual DNS, DHCP, time, update and package mirror dependencies.
3. Prepare host allow rules and audit/logging mode where available.
4. Prepare independent Debian nftables rules with loopback and established/related return traffic.
5. Test DNS, DHCP renewal, time sync, Windows Update, Debian signed package metadata, LAN SSH and local service behavior.
6. Verify denied traffic is logged without secrets/payload capture.
7. Enable default outbound block only after positive tests and local recovery are proven.
8. Reboot both systems and repeat tests; version policy and rollback steps.

## Recovery

Keep physical TUF access and local Administrator session. Export Windows firewall policy. Prepare tested local restoration of previous policy. Keep Debian console via VirtualBox and a known-good nftables rollback command. Never rely on SSH as the only recovery path while changing guest firewall. Test rollback before enforcement.

## Blanket-deny failure modes

A blanket outbound block can break DHCP, DNS, NTP, Windows Update, Microsoft Store/Defender reputation/signature updates, Debian repositories, certificate revocation/status checks, package mirrors, remote administration, licensing and online integrations. It can strand the host if DNS or management traffic is blocked.

## Future acceptance

Every allowed destination/protocol/port/service has documented purpose; host and guest policies are independent; DNS/DHCP/time/update tests pass; unapproved outbound tests fail; SSH remains LAN-scoped; local services remain loopback-only; recovery is exercised. Egress restriction alone is not proof of zero telemetry.
