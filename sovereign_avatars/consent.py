"""Per-channel voice consent switches. Consent is never inherited across a flip."""
from threading import RLock

class VoiceConsent:
    def __init__(self):
        self._lock = RLock()
        self._enabled = {"steve": False, "aristotle": False}

    def is_enabled(self, channel: str) -> bool:
        with self._lock:
            return self._enabled[channel]

    def grant(self, channel: str, *, documented_permission: bool) -> None:
        if not documented_permission:
            raise PermissionError("voice consent/permission evidence is absent")
        with self._lock:
            self._enabled[channel] = True

    def revoke(self, channel: str) -> None:
        with self._lock:
            self._enabled[channel] = False

    def force_off_on_flip(self, channel: str) -> None:
        # Explicit policy: a channel transition never turns voice on.
        with self._lock:
            self._enabled[channel] = False
