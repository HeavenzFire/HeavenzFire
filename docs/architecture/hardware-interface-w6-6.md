# W6-6 — Sovereign Hardware Interface Layer

**Status:** interface prototype and test fixtures; no production hardware driver or live attestation is claimed.  
**Repository:** `HeavenzFire/HeavenzFire`  
**Branch:** `worker/W6-6-hardware-interface`

## Goals and invariants

- Offline-first: discovery and local policy work without a cloud service.
- Least privilege: drivers are adapters behind typed contracts; no automatic kernel-module loading.
- Fail closed: unsigned manifests, unverified quotes, stale/malformed readings, and unauthorized capabilities are rejected.
- Evidence over assertion: inventory, driver provenance, measurements, and attestation results are separate records.
- Hybrid readiness: classical device APIs remain usable while cryptographic identity and transport can be upgraded to post-quantum profiles.
- No telemetry export, advertising, device fingerprinting, or serial-number collection by default.

## Layering

```text
Applications / UnifiedField control plane
                 |
     Hardware capability broker
       /          |            \
  Sensors       GPU          Trust provider
  adapters    adapters       TPM 2.0 / secure element
       \          |            /
         Normalized typed interfaces
                 |
     Signed manifest + policy gate
                 |
       OS drivers / vendor runtimes
```

The broker exposes capabilities, not unrestricted device handles. The initial Python package defines contracts and validation only. A Linux adapter may read approved sysfs/hwmon and DRM metadata paths; it must use an explicit allowlist, read-only access, bounded parsing, and no shell invocation. GPU adapters may use vendor APIs (NVML, ROCm SMI, Level Zero) behind optional packages; the core package does not depend on them.

## Interface contracts

- **Sensors:** stable local sensor IDs, metric, value, unit, monotonic timestamp, source. Per-metric physical ranges and freshness thresholds are signed policy. A bad reading is marked invalid; it must never silently become zero.
- **GPU:** vendor/model/device ID, memory capacity when available, compute API and driver version. Discovery is not proof of a trustworthy GPU. Compute execution is a separate permission.
- **TPM 2.0:** obtain a fresh nonce-bound quote over an explicit PCR selection; verify quote signature, qualifying data, PCR digest, event log and endorsement/attestation chain against local trust policy. Never treat a quote blob alone as verified.
- **Secure element:** use PKCS#11 or vendor API abstraction for key generation/signing; private keys remain non-exportable where supported. Do not emulate secure-element guarantees in software.
- **Driver provenance:** canonical manifest, SHA-256 artifact digest, signer, signature, platform and explicit capability allowlist. Signature verification and artifact digest verification are mandatory before activation.
- **Attestation:** verifier is independent from provider. Reject nonce mismatch, unknown signer, invalid quote, disallowed PCR state, rollback, and incomplete event log according to policy.

## Quantum-classical hybrid boundary

The hardware layer does not claim quantum hardware access. It exposes a classical capability broker and a crypto-provider boundary. PQ migration should use standardized ML-KEM / ML-DSA implementations in the cryptography layer, with hybrid classical+PQC protocol negotiation and downgrade resistance. TPM quote formats and firmware support remain platform-specific; PQ signatures are not assumed to be supported by TPM firmware. Bind software PQ identities to hardware-protected classical roots only through a documented, reviewed enrollment policy.

## Threat model and controls

| Threat | Control |
|---|---|
| Malicious/compromised driver | Signed artifact, capability allowlist, sandboxed adapter process, rollback |
| Spoofed sensor values | Source identity, freshness, bounds policy, cross-sensor plausibility checks |
| GPU device spoofing | Treat discovery as informational; attest host/boot chain separately |
| Replayed TPM quote | Random 128-bit-or-greater nonce and verifier nonce binding |
| Compromised host kernel | State explicitly that local software cannot fully attest a hostile kernel; remote verifier policy and measured boot required |
| Device serial leakage | Pseudonymous local IDs; serial collection disabled by default |
| Online dependency outage | Cached signed policy and local queue; no cloud required for read-only discovery |

## Linux implementation plan

1. Read-only discovery: `/sys/class/hwmon`, `/sys/class/drm`, `/sys/devices` via allowlisted paths.
2. GPU providers: optional NVML, ROCm SMI, or Level Zero adapters, each version-pinned and capability-limited.
3. TPM: TPM2-TSS or `tpm2-tools` provider isolated behind a narrow service API; do not shell out from core library.
4. Secure element: PKCS#11 provider with object labels and non-exportable key policy.
5. Broker: Unix-domain socket, peer credentials, request schema validation, rate limits, and explicit per-device grants.
6. Evidence: canonical JSON records with schema version, timestamps, adapter version, policy digest, and verifier outcome. Sign audit bundles outside the driver process.

## Acceptance tests

The committed unit tests exercise malformed sensor readings, GPU identity typing, unsigned driver rejection, capability allowlists, nonce mismatch, and verifier rejection. They use fakes and prove contract behavior only. They do not prove a physical TPM, secure element, sensor, or GPU is present or correctly operating.

## Not yet implemented / required before production

- Real Linux sysfs/hwmon and DRM adapters, tested on target hardware.
- NVML/ROCm/Level Zero integrations and driver compatibility matrix.
- TPM2 quote creation and independent cryptographic quote/PCR/event-log verification.
- PKCS#11 secure-element integration and key lifecycle tests.
- Driver sandbox service, measured boot policy, signed update/rollback mechanism.
- Hardware-in-the-loop CI, fault injection, and Muse review.
- Runtime evidence from the target HeavenzFire host.

## Safety boundary

This worker does not load, unload, flash, or modify firmware; does not write device registers; does not actuate sensors; and does not run GPU workloads. All future write-capable controls require a separate permission model, explicit operator authorization, and hardware-specific safety review.
