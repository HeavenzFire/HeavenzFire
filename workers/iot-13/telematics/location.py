"""Opt-in location consent primitive. Location is never written to diagnostic store."""
class LocationConsent:
    def __init__(self):
        self._enabled = False

    @property
    def enabled(self) -> bool:
        return self._enabled

    def grant(self, explicit_user_consent: bool) -> None:
        if explicit_user_consent is not True:
            raise PermissionError("explicit user consent required")
        self._enabled = True

    def revoke(self) -> None:
        self._enabled = False

    def accept_fix(self, latitude: float, longitude: float) -> tuple[float, float]:
        if not self._enabled:
            raise PermissionError("location collection is disabled")
        if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
            raise ValueError("invalid coordinates")
        return (float(latitude), float(longitude))
