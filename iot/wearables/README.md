# IOT-11 — Wearable / Health Sensor Ingestion

**Status:** implementation scaffold; research-only; not a medical device.

## Safety and privacy contract
- Pairing and ingestion are disabled until a device-specific, purpose-specific consent grant is recorded.
- Only Zach-owned devices may be enrolled; ownership is an operator attestation, not inferred from BLE identity.
- BLE is a local transport. This package has no cloud client, telemetry, analytics, advertising, or automatic upload path.
- Raw payloads are not persisted. The host chooses whether to retain normalized samples in a protected local store.
- Revocation blocks subsequent ingestion immediately. Revocation and deletion of previously stored records are separate explicit operations.
- No diagnosis, treatment advice, medication recommendation, dose calculation, or closed-loop actuation.
- PBPK coupling is a research interface only; it does not infer patient parameters or recommend dosing.

## Flow
1. Operator attests device ownership and records consent for exact metrics and purpose.
2. Host BLE adapter reads GATT values locally; this package does not scan or pair.
3. WearableIngestor validates grant, characteristic, timestamp, unit, and engineering bounds.
4. Caller may pass the sample to the PBPK research adapter.
5. Evidence stays local; this package performs no network operation.

## BLE integration
Implement a host-owned BleTransport.read_gatt(device_id, characteristic_uuid). Keep scanning, pairing, and adapter permissions in the host. Use opaque local device IDs; BLE identifiers do not prove ownership.

## Metric registry
Built-in allowlist: heart rate (bpm), SpO2 (%), and temperature (°C). Steps can be added through the reviewed vendor-metric path. Bounds reject malformed values; they are not clinical reference ranges.

## Tests
\`\`\`sh
python -m unittest discover -s iot/wearables/tests -v
\`\`\`

## Evidence naming
Use evidence/iot-11-wearables/<UTC timestamp>/<artifact>. Record commit, branch, test command/exit code, runtime, synthetic-vs-device classification, ownership attestation reference (never serial/address), consent grant ID, and SHA-256 manifest. Exclude names, birth dates, raw BLE addresses, credentials, and unredacted health records.

## Acceptance gaps
No physical wearable was paired or accessed. BLE adapter integration, GATT mapping validation, hardware interoperability, encrypted-at-rest storage, retention/deletion implementation, device accuracy checks, and regulatory/privacy review remain host-application work.
