"""Concrete FIPS 203/204 adapters backed by pyca/cryptography.

Pin cryptography==48.0.1 in requirements-pqc.txt. This is a provider
integration, not a claim that the installed backend is FIPS validated or
independently audited. Deployment must separately attest its OpenSSL backend.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from cryptography.exceptions import InvalidSignature, UnsupportedAlgorithm
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import mlkem, mldsa

KEM_NAME = "ML-KEM-768"
SIGNATURE_NAME = "ML-DSA-65"


def _password(value: bytes) -> serialization.BestAvailableEncryption:
    if not isinstance(value, bytes) or len(value) < 16:
        raise ValueError("private-key encryption password must be at least 16 bytes")
    return serialization.BestAvailableEncryption(value)


def _private_pem(key: Any, password: bytes) -> bytes:
    return key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        _password(password),
    )


def _load_private(pem: bytes, password: bytes) -> Any:
    if not isinstance(pem, bytes) or not pem.startswith(b"-----BEGIN ENCRYPTED PRIVATE KEY-----"):
        raise ValueError("encrypted PKCS8 private key required")
    return serialization.load_pem_private_key(pem, password=password)


def _raw_public(key: Any) -> bytes:
    return key.public_key().public_bytes(
        serialization.Encoding.Raw,
        serialization.PublicFormat.Raw,
    )


@dataclass(frozen=True)
class KeyPair:
    public_key: bytes
    encrypted_private_key_pem: bytes
    algorithm: str


class CryptographyMLKEM768:
    """FIPS 203 ML-KEM-768 adapter using pyca/cryptography."""

    algorithm = KEM_NAME

    def generate_keypair(self, password: bytes) -> KeyPair:
        private = mlkem.MLKEM768PrivateKey.generate()
        return KeyPair(_raw_public(private), _private_pem(private, password), self.algorithm)

    def encapsulate(self, public_key: bytes) -> tuple[bytes, bytes]:
        if not isinstance(public_key, bytes):
            raise TypeError("ML-KEM public key must be bytes")
        recipient = mlkem.MLKEM768PublicKey.from_public_bytes(public_key)
        secret, ciphertext = recipient.encapsulate()
        return ciphertext, secret

    def decapsulate(self, ciphertext: bytes, encrypted_private_key_pem: bytes, password: bytes) -> bytes:
        if not isinstance(ciphertext, bytes):
            raise TypeError("ML-KEM ciphertext must be bytes")
        private = _load_private(encrypted_private_key_pem, password)
        if not isinstance(private, mlkem.MLKEM768PrivateKey):
            raise ValueError("wrong private-key algorithm; expected ML-KEM-768")
        return private.decapsulate(ciphertext)


class CryptographyMLDSA65:
    """FIPS 204 ML-DSA-65 adapter using pyca/cryptography."""

    algorithm = SIGNATURE_NAME

    def generate_keypair(self, password: bytes) -> KeyPair:
        private = mldsa.MLDSA65PrivateKey.generate()
        return KeyPair(_raw_public(private), _private_pem(private, password), self.algorithm)

    def sign(self, encrypted_private_key_pem: bytes, password: bytes, message: bytes, *, context: bytes = b"heavenzfire-v1") -> bytes:
        if not isinstance(message, bytes):
            raise TypeError("message must be bytes")
        if len(context) > 255:
            raise ValueError("ML-DSA context must not exceed 255 bytes")
        private = _load_private(encrypted_private_key_pem, password)
        if not isinstance(private, mldsa.MLDSA65PrivateKey):
            raise ValueError("wrong private-key algorithm; expected ML-DSA-65")
        return private.sign(message, context)

    def verify(self, public_key: bytes, message: bytes, signature: bytes, *, context: bytes = b"heavenzfire-v1") -> bool:
        if len(context) > 255:
            return False
        try:
            public = mldsa.MLDSA65PublicKey.from_public_bytes(public_key)
            public.verify(signature, message, context)
            return True
        except (InvalidSignature, ValueError, TypeError, UnsupportedAlgorithm):
            return False
