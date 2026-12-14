import unittest

from provider import (
    CryptographyMLDSA65,
    CryptographyMLKEM768,
    Ed25519SignerAdapter,
    MLDSA65SignerAdapter,
    MLKEM768KEMAdapter,
    X25519KEXAdapter,
)
from hybrid import hybrid_encapsulate, hybrid_decapsulate, hybrid_sign, hybrid_verify

PASSWORD = b"unit-test-password-material-32bytes"
CLASSICAL_PASSWORD = b"classical-key-password-material"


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

    def test_private_keys_are_encrypted_pkcs8(self):
        for pair in (self.kem.generate_keypair(PASSWORD), self.sig.generate_keypair(PASSWORD)):
            self.assertTrue(pair.encrypted_private_key_pem.startswith(b"-----BEGIN ENCRYPTED PRIVATE KEY-----"))
            self.assertNotIn(b"BEGIN PRIVATE KEY-----", pair.encrypted_private_key_pem)

    def test_real_x25519_ml_kem_hybrid_round_trip(self):
        kem_pair = self.kem.generate_keypair(PASSWORD)
        classical = X25519KEXAdapter(CLASSICAL_PASSWORD)
        responder_public, responder_private = classical.generate_keypair()
        envelope, _ephemeral_private, initiator_key = hybrid_encapsulate(
            MLKEM768KEMAdapter(PASSWORD),
            classical,
            kem_pair.public_key,
            responder_public,
        )
        responder_key = hybrid_decapsulate(
            MLKEM768KEMAdapter(PASSWORD),
            classical,
            envelope,
            kem_pair.encrypted_private_key_pem,
            responder_private,
        )
        self.assertEqual(initiator_key, responder_key)

    def test_real_mldsa_ed25519_hybrid_signature_requires_both(self):
        pq_pair = self.sig.generate_keypair(PASSWORD)
        classical = Ed25519SignerAdapter(PASSWORD)
        classical_pair = classical.generate_keypair()
        pq_signer = MLDSA65SignerAdapter(PASSWORD)
        message = b"hybrid-signed-message"
        signature = hybrid_sign(
            pq_signer, classical,
            pq_pair.encrypted_private_key_pem,
            classical_pair.encrypted_private_key_pem,
            message,
            context="unit-test",
        )
        self.assertTrue(hybrid_verify(
            pq_signer, classical,
            pq_pair.public_key, classical_pair.public_key,
            message, signature, context="unit-test",
        ))
        self.assertFalse(hybrid_verify(
            pq_signer, classical,
            pq_pair.public_key, classical_pair.public_key,
            message + b"altered", signature, context="unit-test",
        ))


if __name__ == "__main__":
    unittest.main()
