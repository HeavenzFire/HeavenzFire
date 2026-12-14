"""Strict, read-only OBD-II response parsing (SAE J1979 common PIDs)."""
from __future__ import annotations
from dataclasses import dataclass
import re
from typing import Iterable

class OBDParseError(ValueError):
    pass

@dataclass(frozen=True)
class Reading:
    pid: str
    name: str
    value: float
    unit: str

_PID_DECODERS = {
    "04": (1, "engine_load_pct", "%", lambda b: b[0] * 100.0 / 255.0),
    "05": (1, "coolant_temp_c", "degC", lambda b: b[0] - 40.0),
    "0C": (2, "engine_rpm", "rpm", lambda b: ((b[0] * 256) + b[1]) / 4.0),
    "0D": (1, "vehicle_speed_kph", "km/h", lambda b: float(b[0])),
}
_HEX_RE = re.compile(r"^[0-9A-Fa-f]+$")

def _bytes(payload: str | Iterable[int]) -> list[int]:
    if isinstance(payload, str):
        compact = re.sub(r"[\s>]+", "", payload)
        if not compact or len(compact) % 2 or not _HEX_RE.fullmatch(compact):
            raise OBDParseError("response must contain complete hexadecimal bytes")
        return [int(compact[i:i+2], 16) for i in range(0, len(compact), 2)]
    values = list(payload)
    if any(type(v) is not int or not 0 <= v <= 255 for v in values):
        raise OBDParseError("byte values must be integers in [0,255]")
    return values

def decode_pid(pid: str, payload: str | Iterable[int]) -> Reading:
    pid = pid.upper().removeprefix("0X")
    if pid not in _PID_DECODERS:
        raise OBDParseError(f"unsupported PID: {pid}")
    count, name, unit, decoder = _PID_DECODERS[pid]
    data = _bytes(payload)
    if len(data) != count:
        raise OBDParseError(f"PID {pid} requires {count} data byte(s), got {len(data)}")
    value = float(decoder(data))
    minimum = -40.0 if pid == "05" else 0.0
    if not (value >= minimum and value < float("inf")):
        raise OBDParseError("decoded value is outside the supported finite range")
    return Reading(pid, name, round(value, 4), unit)

def parse_obd_response(response: str, expected_mode: str, expected_pid: str) -> Reading:
    """Parse a single ECU response; reject headers, errors, and mismatched IDs."""
    tokens = re.sub(r"[>\r\n]", " ", response).split()
    tokens = [t.upper() for t in tokens if t]
    if any(t in {"NO", "DATA", "ERROR", "UNABLE", "SEARCHING...", "STOPPED"} for t in tokens):
        raise OBDParseError("adapter reported no data or an error")
    if tokens and len(tokens[0]) in (3, 8) and _HEX_RE.fullmatch(tokens[0]):
        tokens = tokens[1:]
    if len(tokens) < 2 or tokens[0] != f"{int(expected_mode,16)+0x40:02X}" or tokens[1] != expected_pid.upper():
        raise OBDParseError("response mode/PID does not match request")
    return decode_pid(expected_pid, "".join(tokens[2:]))

def decode_dtc(raw: str | Iterable[int]) -> list[str]:
    """Decode Mode 03 two-byte DTC pairs; 0000 padding is ignored."""
    data = _bytes(raw)
    if len(data) % 2:
        raise OBDParseError("DTC payload must contain complete two-byte codes")
    prefixes = "PCBU"
    out = []
    for i in range(0, len(data), 2):
        a, b = data[i], data[i+1]
        if a == 0 and b == 0:
            continue
        system = prefixes[(a >> 6) & 0x03]
        digit = (a >> 4) & 0x03
        out.append(f"{system}{digit}{a & 0x0F:X}{b:02X}")
    return out

def parse_dtc_response(response: str | Iterable[int]) -> list[str]:
    """Parse raw Mode 03 DTC bytes or a positive-response 43 frame."""
    data = _bytes(response)
    if data and data[0] == 0x43:
        data = data[1:]
    return decode_dtc(data)
