# IOT-1 Legion — Permanent IoT Core

Status: **reference implementation / integration scaffold**, not device-certified firmware.

## Security boundary
This worker operates only on explicitly enrolled, Zach-owned devices and origins. It does not discover or control unknown devices. Enrollment is out-of-band and owner-authorized. Default-deny applies to device admission, topic publication/subscription, CoAP resources, and network egress.

## Architecture
- **Sensor/device:** unique keypair and immutable device ID; no shared fleet secret.
- **Edge:** MQTT 5 topics and CoAP resources are mapped to the same authorization decision.
- **Local core:** durable local event journal, policy evaluation, Seraphim watcher and OTA verifier.
- **Macro/federation:** optional, explicit allowlisted peers; offline operation remains authoritative.
- **Fractal hierarchy:** sensor → device → edge → local core → optional federation. Each layer can narrow permissions, never widen them.
- **Quantum-to-macro interface:** deterministic ternary policy result (-1 DENY, 0 ABSTAIN, +1 ALLOW). This is a policy abstraction, not a claim of quantum hardware execution.

## Included
- Python standard-library policy core (identity, topic/resource authorization, egress, watcher and signed-update verification).
- Mosquitto local-only example with anonymous access disabled and ACL enforcement.
- Zach-origin service worker with offline queue and no third-party requests.
- Unit tests using generated test keys and temporary state.

## Run tests
```sh
python -m unittest discover -s workers/iot-1-legion/tests -v
```

## Integration adapters
MQTT and CoAP network adapters are deliberately kept outside the trusted policy core. The broker/gateway must call `authorize_message()` / `authorize_resource()` before forwarding. Do not expose broker or CoAP listeners to a LAN/WAN until Zach selects the interface, firewall, certificates and device inventory.

## OTA
Manifests are canonical JSON signed with Ed25519. Verify the manifest and artifact SHA-256 before staging. Production rollout still requires bootloader-level secure boot, anti-rollback storage, power-loss testing and device-specific recovery validation.

## Egress
The core's policy returns DENY unless a destination is explicitly allowlisted. OS firewall enforcement is required; application checks alone are not a network firewall.

## Blockers requiring Zach's devices
See `BLOCKERS.md`. No physical-device tests, radio pairing, firmware flashing, broker deployment or firewall changes have been performed by this branch author.
