import os
import unittest

from cryptography.exceptions import InvalidSignature
from provider import CryptographyMLDSA65, CryptographyMLKEM768

PASSWORD = b"unit-test-password-material-32bytes"


class RealProviderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.kem = CryptographyMLKEM768()
        cls.sig = CryptographyMLDSA65()

    def test_ml_kem_768_real_round_trip(self):
        pair = self.kem.generate_keypair(PASSWORD)
        ciphertext, sender_secret = self.kem.encapsulate(pair.public_key)
        receiver_secret = self.kem.decapsulate(ciphertext, pair.encrypted_private_key_pem, PASSWORD)
        self.assertEqual(sender_secret, receiver_secret)
        self.assertEqual(len(sender_secret), 32)

    def test_ml_kem_rejects_wrong_password_and_malformed_ciphertext(self):
        pair = self.kem.generate_keypair(PASSWORD)
        with self.assertRaises(Exception):
            self.kem.decapsulate(b"bad", pair.encrypted_private_key_pem, b"wrong-password-material")
        with self.assertRaises(ValueError):
            self.kem.decapsulate(b"bad", pair.encrypted_private_key_pem, PASSWORD)

    def test_ml_dsa_65_real_sign_verify_and_tamper(self):
        pair = self.sig.generate_keypair(PASSWORD)
        message = b"heavenzfire:pqc:provider-integration:test"
        signature = self.sig.sign(pair.encrypted_private_key_pem, PASSWORD, message)
        self.assertTrue(self.sig.verify(pair.public_key, message, signature))
        self.assertFalse(self.sig.verify(pair.public_key, message + b"!", signature))
        self.assertFalse(self.sig.verify(pair.public_key, message, signature[:-1]))

    def test_ml_dsa_wrong_password_and_context_bounds(self):
        pair = self.sig.generate_keypair(PASSWORD)
        with self.assertRaises(Exception):
            self.sig.sign(pair.encrypted_private_key_pem, b"wrong-password-material", b"x")
        with self.assertRaises(ValueError):
            self.sig.sign(pair.encrypted_private_key_pem, PASSWORD, b"x", context=b"x" * 256)
        self.assertFalse(self.sig.verify(pair.public_key, b"x", b"bad", context=b"x" * 256))

    def test_private_key_is_encrypted_pkcs8_not_plaintext(self):
        for pair in (self.kem.generate_keypair(PASSWORD), self.sig.generate_keypair(PASSWORD)):
            self.assertTrue(pair.encrypted_private_key_pem.startswith(b"-----BEGIN ENCRYPTED PRIVATE KEY-----"))
            self.assertNotIn(b"PRIVATE KEY-----\n", pair.encrypted_private_key_pem.replace(b"ENCRYPTED ", b""))


if __name__ == "__main__":
    unittest.main()
