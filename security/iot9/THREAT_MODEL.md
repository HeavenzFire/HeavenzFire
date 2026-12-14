# IOT-9 Security Threat Model and Hardening Baseline

Status: offline design and policy verification only. This is not a device audit, penetration test, firmware certification, or deployed firewall change.

## Scope and authorization
Only Zach-owned devices, gateways, networks, firmware images, and origins explicitly inventoried by the owner are in scope. This module validates declarative policy and supplied firmware metadata offline. It does not scan networks, connect to devices, download firmware, exploit services, change router rules, commission devices, or contact external hosts.

Do not commit credentials, private keys, MAC addresses, serial numbers, precise home topology, personal data, or unredacted logs.

## Assets and objectives
- Device identity and commissioning authority.
- Gateway/router configuration and segmentation boundaries.
- Firmware image, signing provenance, update channel, and rollback state.
- Local event ledger, policy files, and backups.
- Availability and safe operation of actuators and sensors.
- Privacy of occupancy, motion, environmental, and energy telemetry.

Objectives: confidentiality, integrity, availability, authenticity, least privilege, explicit consent, recoverability, and zero unsolicited telemetry.

## Trust zones
| Zone | Contents | Default policy |
|---|---|---|
| Z-MGMT | Owner-controlled management plane | No inbound from IoT/guest |
| Z-CORE | Local controller, broker, policy, ledger | Only enumerated local service flows |
| Z-IOT | Commissioned sensors and actuators | No peer-to-peer by default; no WAN egress |
| Z-GUEST | Guest and untrusted clients | No private-zone access |
| Z-UPDATE | Owner-operated update staging | Offline/import-first; no device WAN |

VLAN IDs, addresses, interfaces, router brands, and physical topology are deployment-specific and must be supplied by the owner.

## Threat register
| ID | Threat | Impact | Required mitigation |
|---|---|---|---|
| T01 | Compromised/counterfeit firmware | Persistent compromise | Provenance, signature, SHA-256, version and rollback checks |
| T02 | Flat network | Lateral movement | Zone isolation, deny-by-default ACLs, negative flow tests |
| T03 | Device phones home | Privacy loss/exfiltration | Egress default-deny, owner-gateway counters and packet review |
| T04 | Weak commissioning/shared credentials | Unauthorized enrollment | Owner approval, per-device identity, rotate defaults |
| T05 | Broker/API authorization failure | Command injection/data disclosure | Authenticated transport, per-device ACLs, resource allowlists |
| T06 | Replay/downgrade/unsigned OTA | Unauthorized state change | Signed metadata, rollback floor, freshness and replay protection |
| T07 | Exposed management plane | Gateway takeover | Management-only access, MFA where available, no WAN admin |
| T08 | Vulnerable/abandoned device | Unpatchable compromise | Inventory, support/EOL tracking, isolate or retire |
| T09 | Unsafe actuator command | Physical harm | Independent interlocks, manual override, safe-state behavior |
| T10 | Log/backup tampering | Loss of auditability | Append-only local ledger, integrity checkpoints, offline backups |
| T11 | DNS/NTP abuse or covert egress | Policy bypass/metadata leak | Explicit local resolver/time source or offline mode |
| T12 | Denial of service/battery exhaustion | Loss of monitoring/control | Rate limits, bounded retries, resource budgets, safe degraded mode |

## Security invariants
1. Unknown zone, device, destination, protocol, or port is denied.
2. Wildcard destinations, any-port rules, public IP allow rules, 0.0.0.0/0 and ::/0 are forbidden.
3. No outbound WAN allow rule is accepted. Update import is owner-operated, not device egress.
4. A flow requires exact source zone, destination zone, protocol, port, authenticated transport, purpose, approval, and review date.
5. IoT devices cannot administer gateways, controllers, or other devices.
6. A hash alone does not establish firmware trust; provenance, signature verification, version, and rollback are separate requirements.
7. Missing/unknown evidence is ABSTAIN/FAIL, never PASS.
8. Tests do not transmit packets or contact endpoints.

## Offline firmware audit
For each owner-supplied image:
- Record non-identifying asset alias, vendor, product/model, hardware revision, image version, release date, and support/EOL status.
- Obtain only from vendor's authenticated official channel or owner archive.
- Calculate SHA-256 locally and compare with an independently obtained vendor checksum.
- Verify vendor signature using a trusted public key obtained independently. Record verifier version, key fingerprint, result, and timestamp. Never commit private signing keys.
- Confirm hardware compatibility, secure-boot support/state, anti-rollback, update recovery, and downgrade policy.
- Review release notes, SBOM if supplied, vulnerability advisories, default services, debug interfaces, hard-coded credentials, and update behavior.
- Do not flash, downgrade, run binaries, or alter devices in this worker.
- Missing signature, unknown provenance, hash mismatch, unsupported hardware, or rollback uncertainty means QUARANTINE.

## Owner-operated deployment acceptance
- Inventory in-scope devices and owner-confirmed gateway.
- Create separate zones and deny inter-zone traffic by default.
- Add only justified local flows; document owner, purpose, expiry/review date.
- Apply router ACLs with recovery path and out-of-band owner access.
- Capture redacted rule export and counters before/after.
- Verify deny counters using owner-controlled test devices and benign local services only.
- Capture bounded gateway packet trace to confirm no unexpected egress during agreed idle and controlled-action windows.
- Test DNS, time, update, broker and controller behavior with WAN disconnected.
- Validate physical interlocks and manual override before actuator deployment.

## Limitations
This module cannot prove deployed segmentation, prove device silence, inspect firmware binaries, validate a vendor signature, establish ownership, or certify physical safety. Those require owner-supplied inventory/configuration and independently captured evidence. A declarative allowlist is not an enforcement point. Static tests are not production certification.
