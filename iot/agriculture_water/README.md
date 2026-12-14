# IOT-14 Agriculture & Water Sensors

Offline-first sensing and irrigation decision support for owner-authorized devices.

## Scope and safety boundary

- Soil: volumetric water content (%), soil temperature (°C).
- Water: tank level (%), flow (L/min), line pressure (kPa), rain (mm).
- LoRa: transport-neutral decoder for an authenticated, decoded application payload. It validates a CRC32 integrity field and monotonic per-device sequence numbers. **CRC32 is not authentication or encryption.** Use LoRaWAN OTAA/AES security at the network layer and provision only devices you own or are authorized to operate.
- Rules produce recommendations and local alerts only. This package never opens valves, starts pumps, or writes actuator commands.
- No cloud endpoint, analytics, telemetry, GPS, or external network client is included.

## Payload format

UTF-8 JSON object:

```json
{
  "device_id": "field-node-01",
  "sequence": 7,
  "observed_at": 1797278400,
  "sensors": {
    "soil_moisture_pct": 21.5,
    "soil_temperature_c": 18.2,
    "tank_level_pct": 43.0,
    "flow_lpm": 0.0,
    "pressure_kpa": 180.0,
    "rain_mm": 0.0
  },
  "crc32": "a1b2c3d4"
}
```

CRC is the eight-character lowercase hexadecimal CRC32 of the canonical JSON encoding of all fields except `crc32` (UTF-8, sorted keys, compact separators). The example CRC is illustrative; calculate it for actual packets.

## Quick start

```python
from agriculture_water import LocalMonitor, IrrigationPolicy, decode_lora_payload

monitor = LocalMonitor(policy=IrrigationPolicy())
reading = decode_lora_payload(raw_bytes)
decision = monitor.ingest(reading, now_epoch=reading.observed_at)
print(decision.recommendation, decision.alerts)
```

Call `ingest` with a trusted local clock value. Configure thresholds for crop, soil type, sensor placement, and local agronomy before use. Never use this prototype as the sole basis for irrigation or flood protection.

## Tests

Run from this directory:

```sh
python -m unittest discover -s tests -v
```
