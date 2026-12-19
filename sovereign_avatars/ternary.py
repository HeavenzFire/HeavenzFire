"""Deterministic ternary evidence states: +1 measured, 0 specified/untested, -1 blocked/unknown."""
from enum import IntEnum

class Gate(IntEnum):
    BLOCK = -1
    SPECIFIED = 0
    PASS = 1

def normalize_gate(value) -> Gate:
    if isinstance(value, bool) or value not in (-1, 0, 1):
        raise ValueError("gate must be exactly -1, 0, or +1")
    return Gate(value)

def aggregate_gate(values) -> Gate:
    states = [normalize_gate(v) for v in values]
    if not states:
        return Gate.SPECIFIED
    if Gate.BLOCK in states:
        return Gate.BLOCK
    if all(v == Gate.PASS for v in states):
        return Gate.PASS
    return Gate.SPECIFIED
