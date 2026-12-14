IOT-3 — Device identity, trust, and signed OTA

Scope: Zach-owned devices only. This reference package does not discover, enroll, control, or update devices automatically.

Security properties:
- Per-device Ed25519 identity, public-key fingerprint, device-ID and generation binding. Included key implementation is software-only; production must use TPM, secure element, or OS keystore with non-exportable keys.
- PQ-ready provider seam for ML-DSA-65. Hybrid mode requires Ed25519 and ML-DSA-65. No PQ implementation is bundled or claimed; select and validate an audited provider and standardized parameters.
- Secure-boot attestation verifier checks freshness, device identity, trusted measured-boot digests, and every algorithm in the trusted boot-key record. Measurements must originate from hardware-backed measured boot; software assertions alone do not prove secure boot.
- Signed OTA validates canonical metadata, device/hardware binding, image SHA-256 and length, minimum bootloader version, trusted signing key, and monotonic firmware version.
- A/B activation stages and verifies inactive slot before activation. Confirm only after independent post-boot health checks; rollback on failed boot. Advance anti-rollback counter only on confirmation.
- Default-deny egress allowlist helper. Enforce in OS firewall and broker; library check is not a firewall.

Platform adapters: hardware monotonic counter (read, advance) and slot adapter (stage, activate, rollback). Staging must write only inactive slot and independently verify readback. MemoryMonotonicStore is test-only, not persistent or tamper-resistant.

Operational rules: enroll only Zach-owned devices with documented authorization; keep device keys separate from OTA release keys; keep OTA root offline; pin trust anchors out-of-band; reject unsigned firmware, unknown hardware, stale attestations, unapproved measurements, lower/equal versions, and missing hybrid signatures; never log secrets; no cloud telemetry or remote management by default; preserve local recovery without network.

Production gates: This code does not configure UEFI/ROM secure boot, TPM PCR policy, hardware counters, flash partitions, bootloader A/B metadata, watchdogs, firewall rules, or real device key stores. These are platform-specific. Require independent security review, power-loss/fault-injection, key rotation/revocation drills, and recovery tests. Hardware validation is not performed by unit tests.

Test: node --test src/device-security/index.test.cjs. Tests contact no live device and flash no hardware.
