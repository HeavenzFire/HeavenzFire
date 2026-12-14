"""Small LoRa application-payload codec.

This is not a LoRa radio driver or LoRaWAN security implementation. The caller
must supply the decoded application payload from an authorized gateway.
"""

import json
import zlib
from typing import Any, Dict

from .models import SensorReading


class LoRaPayloadError(ValueError):
    """Malformed, corrupt, or unsupported sensor payload."""


_ALLOWED_FIELDS = {
    "soil_moisture_pct",
    "soil_temperature_c",
    "tank_level_pct",
    "flow_lpm",
    "pressure_kpa",
    "rain_mm",
}
_REQUIRED = {"device_id", "sequence", "observed_at", "sensors", "crc32"}


def _canonical_bytes(packet: Dict[str, Any]) -> bytes:
    unsigned = {key: value for key, value in packet.items() if key != "crc32"}
    return json.dumps(unsigned, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


def encode_lora_payload(reading: SensorReading) -> bytes:
    sensors = {key: getattr(reading, key) for key in sorted(_ALLOWED_FIELDS) if getattr(reading, key) is not None}
    packet = {
        "device_id": reading.device_id,
        "sequence": reading.sequence,
        "observed_at": reading.observed_at,
        "sensors": sensors,
    }
    packet["crc32"] = f"{zlib.crc32(_canonical_bytes(packet)) & 0xffffffff:08x}"
    return json.dumps(packet, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


def decode_lora_payload(payload: bytes, *, max_bytes: int = 2048) -> SensorReading:
    if not isinstance(payload, bytes) or not payload or len(payload) > max_bytes:
        raise LoRaPayloadError("payload must be non-empty bytes within configured size limit")
    try:
        packet = json.loads(payload.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise LoRaPayloadError("payload must be valid UTF-8 JSON") from exc
    if not isinstance(packet, dict) or set(packet) != _REQUIRED:
        raise LoRaPayloadError("payload has missing or unknown top-level fields")
    if not isinstance(packet["sensors"], dict):
        raise LoRaPayloadError("sensors must be an object")
    if set(packet["sensors"]) - _ALLOWED_FIELDS:
        raise LoRaPayloadError("payload contains unsupported sensor fields")
    crc = packet["crc32"]
    if not isinstance(crc, str) or len(crc) != 8:
        raise LoRaPayloadError("crc32 must be eight hexadecimal characters")
    try:
        expected = f"{zlib.crc32(_canonical_bytes(packet)) & 0xffffffff:08x}"
    except (TypeError, ValueError) as exc:
        raise LoRaPayloadError("payload contains non-JSON numeric values") from exc
    if crc.lower() != expected:
        raise LoRaPayloadError("CRC32 mismatch")
    try:
        return SensorReading(
            device_id=packet["device_id"],
            sequence=packet["sequence"],
            observed_at=packet["observed_at"],
            **packet["sensors"],
        )
    except (TypeError, ValueError) as exc:
        raise LoRaPayloadError(str(exc)) from exc
