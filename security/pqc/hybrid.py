"""Provider-injected hybrid PQ crypto orchestration.

This module deliberately delegates all primitive operations to audited providers.
It does not implement cryptographic algorithms or claim module validation.
"""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import hmac
from typing import Protocol


class KEM(Protocol):
    def encapsulate(self, public_key: bytes) -> tuple[bytes, bytes]: ...
    def decapsulate(self, ciphertext: bytes, private_key: bytes) -> bytes: ...


class ClassicalKEX(Protocol):
    def generate_keypair(self) -> tuple[bytes, bytes]: ...
    def exchange(self, private_key: bytes, peer_public_key: bytes) -> bytes: ...


class Signer(Protocol):
    def sign(self, private_key: bytes, message: bytes) -> bytes: ...
    def verify(self, public_key: bytes, message: bytes, signature: bytes) -> bool: ...


@dataclass(frozen=True)
class HybridCiphertext:
    version: int
    profile: str
    kem_ciphertext: bytes
    classical_ephemeral_public: bytes


@dataclass(frozen=True)
class HybridSignature:
    version: int
    profile: str
    pq_signature: bytes
    classical_signature: bytes


def _field(value: bytes) -> bytes:
    """Unambiguous 32-bit length-prefixed field encoding."""
    if len(value) > 0xFFFFFFFF:
        raise ValueError("field too large")
    return len(value).to_bytes(4, "big") + value


def hkdf_sha384(ikm: bytes, *, salt: bytes, info: bytes, length: int = 32) -> bytes:
    """HKDF-SHA-384 (RFC 5869); kept small and dependency-free."""
    if not 1 <= length <= 255 * hashlib.sha384().digest_size:
        raise ValueError("invalid HKDF output length")
    prk = hmac.new(salt or bytes(hashlib.sha384().digest_size), ikm, hashlib.sha384).digest()
    out, previous, counter = b"", b"", 1
    while len(out) < length:
        previous = hmac.new(prk, previous + info + bytes([counter]), hashlib.sha384).digest()
        out += previous
        counter += 1
    return out[:length]


def combine_hybrid_secrets(
    classical_secret: bytes,
    pq_secret: bytes,
    *,
    transcript_hash: bytes,
    protocol: str = "heavenzfire",
    version: int = 1,
    profile: str = "X25519+ML-KEM-768",
    length: int = 32,
) -> bytes:
    """Combine both secrets; both inputs are mandatory and transcript-bound."""
    if not classical_secret or not pq_secret:
        raise ValueError("both classical and post-quantum secrets are required")
    if not transcript_hash:
        raise ValueError("transcript hash is required")
    info = b"HF-HYBRID-KDF" + _field(protocol.encode()) + _field(str(version).encode())
    info += _field(profile.encode()) + _field(transcript_hash)
    ikm = _field(classical_secret) + _field(pq_secret)
    return hkdf_sha384(ikm, salt=hashlib.sha384(info).digest(), info=info, length=length)


def hybrid_encapsulate(
    kem: KEM,
    classical: ClassicalKEX,
    peer_kem_public: bytes,
    peer_classical_public: bytes,
) -> tuple[HybridCiphertext, bytes, bytes]:
    """Return envelope, ephemeral classical private key, and derived session key.

    Caller must authenticate the envelope/transcript before using the session key,
    and erase the returned ephemeral private key after the exchange completes.
    """
    kem_ct, pq_secret = kem.encapsulate(peer_kem_public)
    eph_public, eph_private = classical.generate_keypair()
    classical_secret = classical.exchange(eph_private, peer_classical_public)
    transcript = hashlib.sha384(
        b"HF-HYBRID-TRANSCRIPT-v1" + _field(kem_ct) + _field(eph_public)
    ).digest()
    key = combine_hybrid_secrets(classical_secret, pq_secret, transcript_hash=transcript)
    return HybridCiphertext(1, "X25519+ML-KEM-768", kem_ct, eph_public), eph_private, key


def hybrid_decapsulate(
    kem: KEM,
    classical: ClassicalKEX,
    envelope: HybridCiphertext,
    kem_private: bytes,
    classical_private: bytes,
) -> bytes:
    if envelope.version != 1 or envelope.profile != "X25519+ML-KEM-768":
        raise ValueError("unsupported hybrid envelope")
    # Both operations must succeed. No classical-only or PQ-only downgrade path.
    pq_secret = kem.decapsulate(envelope.kem_ciphertext, kem_private)
    classical_secret = classical.exchange(classical_private, envelope.classical_ephemeral_public)
    transcript = hashlib.sha384(
        b"HF-HYBRID-TRANSCRIPT-v1"
        + _field(envelope.kem_ciphertext)
        + _field(envelope.classical_ephemeral_public)
    ).digest()
    return combine_hybrid_secrets(classical_secret, pq_secret, transcript_hash=transcript)


def hybrid_sign(
    pq_signer: Signer,
    classical_signer: Signer,
    pq_private: bytes,
    classical_private: bytes,
    message: bytes,
    *,
    context: str,
) -> HybridSignature:
    payload = b"HF-HYBRID-SIG-v1" + _field(context.encode()) + _field(message)
    return HybridSignature(
        1,
        "Ed25519+ML-DSA-65",
        pq_signer.sign(pq_private, payload),
        classical_signer.sign(classical_private, payload),
    )


def hybrid_verify(
    pq_signer: Signer,
    classical_signer: Signer,
    pq_public: bytes,
    classical_public: bytes,
    message: bytes,
    signature: HybridSignature,
    *,
    context: str,
) -> bool:
    if signature.version != 1 or signature.profile != "Ed25519+ML-DSA-65":
        return False
    payload = b"HF-HYBRID-SIG-v1" + _field(context.encode()) + _field(message)
    # Require both; a missing or invalid component rejects the whole signature.
    return bool(
        signature.pq_signature
        and signature.classical_signature
        and pq_signer.verify(pq_public, payload, signature.pq_signature)
        and classical_signer.verify(classical_public, payload, signature.classical_signature)
    )


_MAX_ENVELOPE_FIELD = 8192
_ENVELOPE_MAGIC = b"HFH1"
_PROFILE_IDS = {"X25519+ML-KEM-768": 1}
_PROFILE_NAMES = {value: key for key, value in _PROFILE_IDS.items()}


def encode_envelope(envelope: HybridCiphertext) -> bytes:
    """Canonical bounded binary encoding for a hybrid KEM envelope."""
    if envelope.version != 1 or envelope.profile not in _PROFILE_IDS:
        raise ValueError("unsupported hybrid envelope")
    if not envelope.kem_ciphertext or not envelope.classical_ephemeral_public:
        raise ValueError("empty hybrid envelope field")
    if len(envelope.kem_ciphertext) > _MAX_ENVELOPE_FIELD or len(envelope.classical_ephemeral_public) > _MAX_ENVELOPE_FIELD:
        raise ValueError("hybrid envelope field too large")
    return (
        _ENVELOPE_MAGIC + bytes([envelope.version, _PROFILE_IDS[envelope.profile]])
        + len(envelope.kem_ciphertext).to_bytes(2, "big")
        + len(envelope.classical_ephemeral_public).to_bytes(2, "big")
        + envelope.kem_ciphertext + envelope.classical_ephemeral_public
    )


def decode_envelope(data: bytes) -> HybridCiphertext:
    """Strict parser: rejects unknown versions, profiles, truncation and trailing bytes."""
    if not isinstance(data, bytes) or len(data) < 10 or len(data) > 2 * _MAX_ENVELOPE_FIELD + 10:
        raise ValueError("invalid hybrid envelope size")
    if data[:4] != _ENVELOPE_MAGIC:
        raise ValueError("invalid hybrid envelope magic")
    version, profile_id = data[4], data[5]
    if version != 1 or profile_id not in _PROFILE_NAMES:
        raise ValueError("unsupported hybrid envelope version or profile")
    kem_len = int.from_bytes(data[6:8], "big")
    classical_len = int.from_bytes(data[8:10], "big")
    if not 1 <= kem_len <= _MAX_ENVELOPE_FIELD or not 1 <= classical_len <= _MAX_ENVELOPE_FIELD:
        raise ValueError("invalid hybrid envelope field length")
    expected = 10 + kem_len + classical_len
    if len(data) != expected:
        raise ValueError("hybrid envelope length mismatch")
    return HybridCiphertext(version, _PROFILE_NAMES[profile_id], data[10:10 + kem_len], data[10 + kem_len:])
