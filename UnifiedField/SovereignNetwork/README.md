# Sovereign Network — W7-1

Branch-scoped opt-in networking primitives for a user-owned device. This module implements deterministic local DNS policy, DNS-over-HTTPS and DNS-over-TLS transport functions, and WireGuard client-profile generation. It does not install drivers, alter routes, modify firewall rules, start privileged listeners, or enroll remote devices automatically.

## DNS policy and encrypted upstreams

- Parse hosts-format and plain-domain blocklists into local sets; no remote list fetching or telemetry.
- Match exact domains and descendants without suffix-lookalike false positives.
- Explicit allowlist takes precedence over blocklist.
- DoH uses HTTPS POST with application/dns-message and certificate validation.
- DoT uses TLS framing (two-byte message length) and certificate validation.
- Configure a trusted upstream explicitly; no public DNS provider is selected by default.

API: require dns-policy.cjs and call createDnsPolicy({ blockedDomains, allowedDomains }); use parseHostsBlocklist(text) for local hosts files. Transport functions are forwardDoh({ upstream: 'https://resolver.example/dns-query', message }) and forwardDot({ upstream: 'tls://resolver.example:853', message }).

These are transport and policy primitives, not a complete recursive DNS server. A production local resolver still needs a DNS listener, query parser, correct blocked-response synthesis, cache policy, upstream selection, and OS-specific DNS handoff. No system DNS settings are changed here.

## WireGuard and PeerLink

WireGuard is the only tunnel data plane; no custom cryptography or VPN protocol is implemented. buildClientProfile renders a client profile from a key generated and held locally by the operator plus an explicitly enrolled peer public key and endpoint. Caller owns secret storage. Never commit private or preshared keys; redact before evidence capture. Default routes are rejected unless allowDefaultRoute is explicitly true.

PeerLink remains the application coordination plane, not the encrypted tunnel. Keep PeerLink loopback-bound or protect remote access with authenticated TLS. This module does not implement NAT traversal, relay, key issuance, peer discovery, or device enrollment.

## Safe activation sequence

1. Generate WireGuard keys locally using the maintained WireGuard tool on the owned device.
2. Exchange public keys only through authenticated, consent-based enrollment.
3. Review AllowedIPs and endpoint before installing the profile.
4. Install/configure the maintained WireGuard driver manually with administrator approval.
5. Verify handshake and route table using platform WireGuard tooling.
6. Test DNS leak behavior on the owned device before setting the resolver as system default.
7. Keep rollback instructions for prior DNS settings and tunnel deactivation.

The repository code intentionally does not execute wg, wg-quick, PowerShell, netsh, firewall, or route commands.

## Verification and honest status

Run: node --test UnifiedField/SovereignNetwork/sovereign-network.test.cjs

Tests cover local policy, input validation, DNS wire framing, transport URL rules, and WireGuard profile safety. They do not prove external DoH/DoT reachability, DNS leak prevention, driver installation, a real WireGuard handshake, NAT traversal, or end-to-end PeerLink over a tunnel. Those require authorized owned-device integration tests.

Implementation tests are local. External resolver tests, WireGuard driver/handshake, and PeerLink-over-WireGuard integration remain pending. No main-branch changes or deployment are performed.
