"""Simulation-first industrial adapter safety reference; no live transport."""

from .adapters import ModbusTcpReadAdapter, OpcUaReadOnlyAdapter, ProtocolError
from .policy import NetworkSegmentationPolicy, ProtocolPolicy
from .simulator import PlcSimulator

__all__ = [
    "ModbusTcpReadAdapter",
    "OpcUaReadOnlyAdapter",
    "ProtocolError",
    "NetworkSegmentationPolicy",
    "ProtocolPolicy",
    "PlcSimulator",
]
