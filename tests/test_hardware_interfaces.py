import unittest

from heavenzfire.hardware.interfaces import (
    AttestationEvidence,
    DriverManifest,
    GpuDevice,
    DeviceIdentity,
    SensorReading,
    authorize_driver,
    verify_attestation,
)


class FakeProvider:
    def __init__(self, evidence):
        self.evidence = evidence

    def quote(self, nonce, pcr_selection):
        return self.evidence


class FakeVerifier:
    def __init__(self, result=True):
        self.result = result

    def verify(self, evidence, expected_nonce):
        return self.result and evidence.nonce == expected_nonce


class HardwareInterfaceTests(unittest.TestCase):
    def test_sensor_rejects_nan(self):
        with self.assertRaises(ValueError):
            SensorReading("temp0", "temperature", float("nan"), "C", 10, "fixture")

    def test_sensor_rejects_zero_timestamp(self):
        with self.assertRaises(ValueError):
            SensorReading("temp0", "temperature", 42.0, "C", 0, "fixture")

    def test_gpu_identity_kind_is_checked(self):
        with self.assertRaises(ValueError):
            GpuDevice(DeviceIdentity("sensor", "vendor", "model", "id"))

    def test_manifest_rejects_unsigned_driver(self):
        with self.assertRaises(ValueError):
            DriverManifest("drv", "1", "linux", "a" * 64, "test", b"", ("read",))

    def test_driver_capability_allowlist(self):
        manifest = DriverManifest("drv", "1", "linux", "a" * 64, "test", b"sig", ("read",))
        authorize_driver(manifest, lambda _: True, {"read"})
        with self.assertRaises(PermissionError):
            authorize_driver(manifest, lambda _: True, {"read", "write"})

    def test_attestation_accepts_verified_nonce_bound_quote(self):
        nonce = b"n" * 32
        evidence = AttestationEvidence("tpm0", nonce, b"opaque-quote", (0, 2, 7))
        result = verify_attestation(FakeProvider(evidence), FakeVerifier(), nonce)
        self.assertEqual(result, evidence)

    def test_attestation_rejects_nonce_mismatch(self):
        nonce = b"n" * 32
        evidence = AttestationEvidence("tpm0", b"x" * 32, b"quote", (0, 2))
        with self.assertRaises(ValueError):
            verify_attestation(FakeProvider(evidence), FakeVerifier(), nonce)

    def test_attestation_fails_closed_when_verifier_rejects(self):
        nonce = b"n" * 32
        evidence = AttestationEvidence("tpm0", nonce, b"quote", (0, 2))
        with self.assertRaises(PermissionError):
            verify_attestation(FakeProvider(evidence), FakeVerifier(False), nonce)


if __name__ == "__main__":
    unittest.main()
