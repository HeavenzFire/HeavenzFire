"""In-memory, consent-bound local Sophia handshake reference implementation.

No medical data, telemetry, persistence, cloud transport, or autonomous actions.
A browser extension must supply origin from trusted sender metadata, never page data.
Attribution: Zachary Dakota Hulse — HeavenzFire.
"""
from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
import secrets
from urllib.parse import urlsplit


class HandshakeError(ValueError):
    pass


class HandshakeState(str, Enum):
    UNBOUND = "UNBOUND"
    CONSENT_PENDING = "CONSENT_PENDING"
    CHALLENGE_ISSUED = "CHALLENGE_ISSUED"
    ESTABLISHED = "ESTABLISHED"
    EXPIRED = "EXPIRED"
    REVOKED = "REVOKED"
    DISCONNECTED = "DISCONNECTED"


@dataclass(frozen=True)
class HandshakeChallenge:
    session_id: str
    origin: str
    purpose: str
    capabilities: tuple[str, ...]
    nonce: str
    issued_at_ms: int
    expires_at_ms: int


@dataclass(frozen=True)
class HandshakeSession:
    session_id: str
    origin: str
    purpose: str
    capabilities: tuple[str, ...]
    established_at_ms: int
    expires_at_ms: int


def _valid_origin(origin: str) -> bool:
    if not isinstance(origin, str) or not origin or "*" in origin or origin == "null":
        return False
    try:
        parsed = urlsplit(origin)
        if parsed.scheme not in ("https", "http") or not parsed.hostname:
            return False
        if parsed.username or parsed.password or parsed.query or parsed.fragment:
            return False
        if parsed.path not in ("", "/"):
            return False
        if parsed.scheme == "http" and parsed.hostname not in ("127.0.0.1", "localhost", "::1"):
            return False
        return True
    except ValueError:
        return False


class LocalHandshake:
    """One-session, one-origin handshake; instantiate anew after worker restart."""

    CHALLENGE_TTL_MS = 60_000
    SESSION_TTL_MS = 300_000

    def __init__(self):
        self.state = HandshakeState.UNBOUND
        self._challenge: HandshakeChallenge | None = None
        self._session: HandshakeSession | None = None

    def request_consent(self, *, origin: str, purpose: str, capabilities: tuple[str, ...]):
        if self.state not in (HandshakeState.UNBOUND, HandshakeState.EXPIRED,
                              HandshakeState.REVOKED, HandshakeState.DISCONNECTED):
            raise HandshakeError("an active handshake transition already exists")
        if not _valid_origin(origin):
            raise HandshakeError("origin must be an exact HTTPS origin or approved loopback HTTP origin")
        if not isinstance(purpose, str) or not purpose.strip() or len(purpose) > 160:
            raise HandshakeError("purpose must be a bounded non-empty string")
        if not isinstance(capabilities, tuple) or not capabilities or len(capabilities) != len(set(capabilities)):
            raise HandshakeError("capabilities must be a non-empty tuple of unique IDs")
        if any(not isinstance(item, str) or not item.strip() or item == "*" for item in capabilities):
            raise HandshakeError("wildcard or empty capability is forbidden")
        self._origin = origin
        self._purpose = purpose.strip()
        self._capabilities = capabilities
        self.state = HandshakeState.CONSENT_PENDING

    def grant_consent(self, *, user_gesture: bool, now_ms: int) -> HandshakeChallenge:
        if self.state != HandshakeState.CONSENT_PENDING:
            raise HandshakeError("consent is not pending")
        if user_gesture is not True:
            raise HandshakeError("direct user gesture is required")
        if isinstance(now_ms, bool) or not isinstance(now_ms, int) or now_ms < 0:
            raise HandshakeError("now_ms must be a non-negative integer")
        challenge = HandshakeChallenge(
            session_id=secrets.token_urlsafe(24),
            origin=self._origin,
            purpose=self._purpose,
            capabilities=self._capabilities,
            nonce=secrets.token_urlsafe(32),
            issued_at_ms=now_ms,
            expires_at_ms=now_ms + self.CHALLENGE_TTL_MS,
        )
        self._challenge = challenge
        self.state = HandshakeState.CHALLENGE_ISSUED
        return challenge

    def complete_challenge(self, *, origin: str, session_id: str, nonce: str, now_ms: int) -> HandshakeSession:
        challenge = self._challenge
        if self.state != HandshakeState.CHALLENGE_ISSUED or challenge is None:
            raise HandshakeError("no live challenge is available")
        if origin != challenge.origin or session_id != challenge.session_id:
            raise HandshakeError("origin or session binding mismatch")
        if not isinstance(nonce, str) or not secrets.compare_digest(nonce, challenge.nonce):
            raise HandshakeError("challenge nonce mismatch")
        if isinstance(now_ms, bool) or not isinstance(now_ms, int) or now_ms < challenge.issued_at_ms:
            raise HandshakeError("invalid challenge completion time")
        if now_ms >= challenge.expires_at_ms:
            self.state = HandshakeState.EXPIRED
            self._challenge = None
            raise HandshakeError("challenge expired")
        session = HandshakeSession(
            session_id=challenge.session_id,
            origin=challenge.origin,
            purpose=challenge.purpose,
            capabilities=challenge.capabilities,
            established_at_ms=now_ms,
            expires_at_ms=now_ms + self.SESSION_TTL_MS,
        )
        self._session = session
        self._challenge = None  # single use
        self.state = HandshakeState.ESTABLISHED
        return session

    def authorize(self, *, origin: str, session_id: str, capability: str, now_ms: int) -> bool:
        session = self._session
        if self.state != HandshakeState.ESTABLISHED or session is None:
            raise HandshakeError("handshake session is not established")
        if origin != session.origin or session_id != session.session_id:
            raise HandshakeError("origin or session binding mismatch")
        if capability not in session.capabilities:
            raise HandshakeError("capability is outside explicit consent scope")
        if isinstance(now_ms, bool) or not isinstance(now_ms, int) or now_ms < 0:
            raise HandshakeError("now_ms must be a non-negative integer")
        if now_ms >= session.expires_at_ms:
            self.state = HandshakeState.EXPIRED
            self._session = None
            raise HandshakeError("handshake session expired")
        return True

    def revoke(self) -> None:
        self._challenge = None
        self._session = None
        self.state = HandshakeState.REVOKED

    def disconnect(self) -> None:
        self._challenge = None
        self._session = None
        self.state = HandshakeState.DISCONNECTED

    def snapshot(self) -> dict[str, object]:
        session = self._session
        return {
            "state": self.state.value,
            "session_id": session.session_id if session else None,
            "origin": session.origin if session else getattr(self, "_origin", None),
            "purpose": session.purpose if session else getattr(self, "_purpose", None),
            "capabilities": list(session.capabilities) if session else list(getattr(self, "_capabilities", ())),
            "expires_at_ms": session.expires_at_ms if session else None,
            "nonce_exposed": False,
        }
