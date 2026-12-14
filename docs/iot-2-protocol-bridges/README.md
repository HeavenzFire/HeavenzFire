# WORKER IOT-2 — Protocol bridges

**Repository:** `HeavenzFire/HeavenzFire`  
**Branch:** `worker/iot-2-protocol-bridges`  
**Scope:** Thread, Matter, Zigbee, Z-Wave, and LoRa event adapters into the local MQTT/CoAP core.

## Safety boundary

- Operate only devices whose owner has explicitly authorized them.
- No discovery, radio scanning, pairing, commissioning, or actuator commands are implemented here. The host's protocol stack must perform those operations after local approval.
- Commissioning grants require owner confirmation, physical-presence confirmation, an unexpired grant, a proof identifier, and an allowlisted device ID.
- Remote commissioning is rejected.
- No default network client, broker, cloud endpoint, or radio driver is created. MQTT/CoAP clients and local destinations must be explicitly injected.
- This package is an adapter boundary, not a certified Thread/Matter/Zigbee/Z-Wave/LoRa stack.

## Architecture

`protocol SDK / local radio gateway` → `ProtocolAdapter.ingest()` → normalized `BridgeEvent` → `CorePublisher` → local MQTT and/or CoAP.

Each protocol adapter shares the same event envelope. A deployment binds each adapter to its own vendor/standard SDK callback and maps SDK events into stable `event_type` and `payload` fields. Do not pass credentials, network keys, install codes, or personally identifying data into event payloads.

## Offline behavior

- Offline or disconnected state queues events in a bounded in-memory FIFO.
- Queue capacity and event TTL are configurable.
- Event IDs are SHA-256 digests of canonical event content; a bounded recent-ID cache suppresses duplicates.
- On reconnect, queued unexpired events flush in FIFO order.
- Transport exceptions fail closed: the adapter switches to offline and retains the event for retry.
- This in-memory queue is not crash-durable. Production deployments needing power-loss recovery must add an encrypted, authenticated local journal and test recovery before enabling field use.

## Security and commissioning

The host application obtains a `CommissioningGrant` only after its own local UI confirms owner approval and physical presence. Keep protocol-specific pairing credentials inside the protocol SDK/secure element; never store them in this bridge layer. Bind the allowlist to the device identity verified by the protocol stack, not a user-supplied display name.

Recommended deployment controls:
1. Dedicated local service identity; no administrator/root runtime.
2. Default-deny network egress; allow only the configured loopback broker/CoAP endpoint.
3. TLS/mTLS for MQTT where supported; DTLS or OS-isolated local transport for CoAP as appropriate.
4. Signed firmware and anti-rollback enforcement in the radio gateway; this package does not perform OTA.
5. Rate limits and schema validation at the SDK boundary.
6. Audit commissioning decisions locally without exporting device secrets.

## Run tests

From repository root:

```sh
python -m unittest discover -s tests -p 'test_iot_bridges.py' -v
```

No hardware or third-party package is required for the unit tests. Hardware-in-loop certification remains a separate acceptance gate for each radio stack and regional frequency plan.
