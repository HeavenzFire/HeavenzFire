# Q13 — Egress default-deny

**Status:** policy and test harness authored; not deployed to any device.  
**Scope:** lawful, Zach-owned hosts, gateways, and IoT devices only.  
**Branch rule:** fractal branch only; no merge and no changes to `main`.

## Security invariant

Outbound traffic is denied unless an owner-reviewed rule explicitly permits the
destination, protocol, port, and device/zone. The allowlist starts empty. Unknown
DNS names, DNS failures, unresolved destinations, and policy-engine errors fail
closed. No telemetry, remote reporting, or external log sink is configured.

## Components

- `policy.json`: machine-readable default-deny policy and empty origin/CIDR sets.
- `gatekeeper-dns.json`: local resolver contract; unknown names are refused and
  public-resolver fallback is forbidden.
- `nftables.conf`: Linux nftables reference template. It defaults input, output,
  and forwarding to drop. It is intentionally not auto-applied.
- `tests/test_egress_policy.py`: standard-library regression tests for policy
  invariants and bypass resistance.

## Gatekeeper and DNS integration

1. Run a locally controlled resolver on loopback or a dedicated gateway address.
2. Configure clients to use only that resolver; disable automatic public-DNS fallback.
3. Refuse names not present in `allowed_origins`; require DNSSEC validation where
   the selected resolver and zone support it.
4. Prevent direct client UDP/TCP 53 and TCP 853. Block DoH by default at the
   application/proxy layer and at known resolver endpoints; do not claim that
   port blocking alone identifies every DoH tunnel.
5. Populate nftables address sets only from successful, owner-approved DNS
   resolutions. Use short TTL-bound set entries and remove them on expiry.
6. Enforce destination IP, protocol, port, and device identity at the firewall.
   DNS allowlisting alone is not an egress security boundary: shared hosting,
   CDNs, CNAMEs, and changing addresses can make domain-to-IP mapping ambiguous.
7. No resolver telemetry, query logs, remote metrics, or fallback resolver.

The JSON files specify the contract; this repository does not assume a particular
Gatekeeper product/API. An adapter must implement the contract and pass tests
before deployment.

## IoT segmentation

Use separate trusted-LAN, IoT, and guest zones/VLANs (or equivalent per-device
isolation on hardware that cannot VLAN). Default-deny inter-zone forwarding.
Permit IoT-to-gateway DHCP/DNS and NTP only when required. Do not permit IoT
devices to initiate connections to trusted-LAN clients. Permit trusted-LAN-to-IoT
management only from named administrator devices and only on required ports.
Do not bridge zones as a workaround. Apply the same egress policy to IPv4 and
IPv6; disable IPv6 on a segment only if it is intentionally unsupported and
neighbor-discovery requirements are understood.

## Safe rollout / rollback

- Inventory the device, active interfaces, resolver, DHCP, management path, and
  required vendor endpoints before writing any allowlist entries.
- Keep local console or other out-of-band recovery access available.
- Validate syntax and policy offline; stage on one noncritical owned device.
- Apply from a local session with a timed rollback mechanism; verify DNS, DHCP,
  management access, IPv4/IPv6 behavior, and required device functions.
- Expand only after measured tests. Never apply this template remotely without
  a verified recovery path. Do not bypass vendor licensing, service controls, or
  quota enforcement.

## Verification and evidence

Run:

```sh
python -m unittest discover -s security/egress/tests -v
```

Evidence naming convention:

```
evidence/Q13-egress-default-deny/<UTC_TIMESTAMP>/
  environment.json
  policy-validation.txt
  firewall-syntax.txt
  dns-bypass-tests.txt
  segmentation-tests.txt
  telemetry-audit.txt
  rollback-check.txt
  SHA256SUMS
```

Record actual device/OS, firmware, interfaces, policy revision, test command,
exit code, timestamp, and artifact hashes. Redact public IPs, MAC addresses,
hostnames, and secrets. A test report must distinguish simulated policy checks
from live packet-capture or device verification. No live-device verification is
claimed by this branch.
