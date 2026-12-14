"""Hardware boundary primitives for HeavenzFire.

This package defines safe, dependency-free contracts. It does not load drivers,
execute GPU kernels, or claim hardware attestation without a platform provider.
"""
from .interfaces import (
    AttestationEvidence,
    AttestationProvider,
    AttestationVerifier,
    DeviceIdentity,
    DriverManifest,
    GpuDevice,
    HardwareInventory,
    SensorReading,
    validate_sensor_reading,
)

__all__ = [
    "AttestationEvidence", "AttestationProvider", "AttestationVerifier",
    "DeviceIdentity", "DriverManifest", "GpuDevice", "HardwareInventory",
    "SensorReading", "validate_sensor_reading",
]
