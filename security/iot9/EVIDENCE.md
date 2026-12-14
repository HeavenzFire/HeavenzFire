# IOT-9 Evidence Packet

Evidence ID: HF-IOT9-SEC-2026-12-14  
Branch: worker/iot-9-security-hardening  
Scope: offline static policy and firmware-manifest validation only.

## Naming convention
- HF-IOT9-THREAT-MODEL-v1.md
- HF-IOT9-NETWORK-POLICY-v1.json
- HF-IOT9-FIRMWARE-MANIFEST-<asset-alias>-<version>.json
- HF-IOT9-TEST-RESULTS-<UTC timestamp>.txt
- HF-IOT9-GATEWAY-CONFIG-<owner-alias>-<UTC timestamp>.redacted
- HF-IOT9-EGRESS-CAPTURE-<owner-alias>-<UTC timestamp>.summary
- HF-IOT9-MUSE-REVIEW-<UTC timestamp>.md
- HF-IOT9-ZACH-ACCEPTANCE-<UTC timestamp>.md

Never include passwords, tokens, private keys, full serials/MACs, household occupancy data, or unredacted packet payloads.

## Produced by this branch
- Threat model and explicit scope boundary.
- Declarative default-deny policy with intentionally empty allowlist.
- Firmware audit schema.
- Offline validators and negative/positive unit tests.

## Not yet produced
- Owner device inventory and proof of authorization.
- Router/firewall configuration export and effective ACL readback.
- Runtime packet capture and egress deny-counter evidence.
- Firmware image hashes and independently verified vendor signatures.
- Device-level secure-boot, OTA, rollback, and recovery results.
- Independent Muse review and Zach acceptance.

## Test commands
    python -m unittest security.iot9.tests.test_verify_policy -v
    python security/iot9/verify_policy.py

Passing static tests do not prove router enforcement, runtime egress denial, device security, or production readiness.
