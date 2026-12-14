"""Typed, fail-closed hardware interfaces; standard library only.

Platform adapters (Linux sysfs, NVML/ROCm, TPM2-TSS, PKCS#11) implement these
protocols. The core never shells out, loads kernel modules, or trusts device
strings as proof of identity.
"""
from __future__ import annotations

from dataclasses import dataclass
from math import isfinite
from typing import Callable, Protocol, Sequence


@dataclass(frozen=True)
class DeviceIdentity:
    """Stable adapter-reported identity; serials should be omitted by default."""
    kind: str
    vendor: str
    model: str
    device_id: str
    driver: str | None = None


@dataclass(frozen=True)
class GpuDevice:
    identity: DeviceIdentity
    memory_bytes: int | None = None
    compute_api: str | None = None
    driver_version: str | None = None
    online: bool = True

    def __post_init__(self) -> None:
        if self.identity.kind != "gpu":
            raise ValueError("GPU identity.kind must be 'gpu'")
        if self.memory_bytes is not None and self.memory_bytes < 0:
            raise ValueError("memory_bytes cannot be negative")


@dataclass(frozen=True)
class SensorReading:
    sensor_id: str
    metric: str
    value: float
    unit: str
    observed_monotonic_ns: int
    source: str

    def __post_init__(self) -> None:
        validate_sensor_reading(self)


def validate_sensor_reading(reading: SensorReading) -> None:
    """Reject malformed, non-finite, or time-invalid readings.

    Metric-specific physical limits belong in signed adapter policy, not here:
    temperature, voltage, and fan speed have different valid domains.
    """
    for name in ("sensor_id", "metric", "unit", "source"):
        if not getattr(reading, name).strip():
            raise ValueError(f"{name} must be non-empty")
    if not isfinite(reading.value):
        raise ValueError("sensor value must be finite")
    if reading.observed_monotonic_ns <= 0:
        raise ValueError("monotonic timestamp must be positive")


@dataclass(frozen=True)
class DriverManifest:
    name: str
    version: str
    platform: str
    artifact_sha256: str
    signer: str
    signature: bytes
    capabilities: tuple[str, ...]

    def __post_init__(self) -> None:
        if len(self.artifact_sha256) != 64:
            raise ValueError("artifact_sha256 must be a 64-character SHA-256 hex digest")
        try:
            int(self.artifact_sha256, 16)
        except ValueError as exc:
            raise ValueError("artifact_sha256 must be hexadecimal") from exc
        if not self.name or not self.version or not self.platform or not self.signer:
            raise ValueError("manifest identity fields must be non-empty")
        if not self.signature:
            raise ValueError("unsigned driver manifests are not accepted")
        if not self.capabilities:
            raise ValueError("driver must declare explicit capabilities")


@dataclass(frozen=True)
class AttestationEvidence:
    """Opaque TPM/secure-element quote plus the challenge it must bind to."""
    device_id: str
    nonce: bytes
    quote: bytes
    pcr_selection: tuple[int, ...]
    event_log: bytes | None = None

    def __post_init__(self) -> None:
        if not self.device_id or len(self.nonce) < 16 or not self.quote:
            raise ValueError("incomplete attestation evidence")
        if not self.pcr_selection or any(i < 0 or i > 23 for i in self.pcr_selection):
            raise ValueError("PCR selection must contain indices in [0, 23]")


class SensorAdapter(Protocol):
    def discover(self) -> Sequence[str]: ...
    def read(self, sensor_id: str) -> SensorReading: ...


class GpuAdapter(Protocol):
    def discover(self) -> Sequence[GpuDevice]: ...


class AttestationProvider(Protocol):
    """Hardware provider obtains a quote; implementations must not fake quotes."""
    def quote(self, nonce: bytes, pcr_selection: Sequence[int]) -> AttestationEvidence: ...


class AttestationVerifier(Protocol):
    """Verifier validates quote signature, nonce binding, PCRs and trust policy."""
    def verify(self, evidence: AttestationEvidence, expected_nonce: bytes) -> bool: ...


class HardwareInventory(Protocol):
    def sensors(self) -> Sequence[str]: ...
    def gpus(self) -> Sequence[GpuDevice]: ...


def verify_attestation(
    provider: AttestationProvider,
    verifier: AttestationVerifier,
    nonce: bytes,
    pcr_selection: Sequence[int] = (0, 2, 4, 7),
) -> AttestationEvidence:
    """Acquire and verify evidence; fail closed on nonce mismatch or verifier failure."""
    if len(nonce) < 16:
        raise ValueError("challenge nonce must be at least 128 bits")
    evidence = provider.quote(nonce, pcr_selection)
    if evidence.nonce != nonce:
        raise ValueError("attestation nonce mismatch")
    if not verifier.verify(evidence, nonce):
        raise PermissionError("hardware attestation verification failed")
    return evidence


def authorize_driver(
    manifest: DriverManifest,
    verify_signature: Callable[[DriverManifest], bool],
    allowed_capabilities: set[str],
) -> None:
    """Check signature and least-privilege capabilities before adapter activation."""
    if not verify_signature(manifest):
        raise PermissionError("driver manifest signature invalid")
    denied = set(manifest.capabilities) - allowed_capabilities
    if denied:
        raise PermissionError("driver requests unauthorized capabilities: " + ", ".join(sorted(denied)))
