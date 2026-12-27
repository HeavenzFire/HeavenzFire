"""Explicit short-lived location consent and diagnostic redaction."""
from dataclasses import dataclass
import math,time
class LocationPrivacyError(PermissionError): pass
@dataclass
class LocationConsent:
    purpose:str
    expires_at:float
    granted:bool=True
    @classmethod
    def grant(cls,purpose:str,*,ttl_seconds:int=300):
        if not purpose.strip(): raise ValueError("Specific purpose required.")
        if not 1<=ttl_seconds<=3600: raise ValueError("Consent TTL must be 1..3600 seconds.")
        return cls(purpose,time.monotonic()+ttl_seconds)
    def require(self):
        if not self.granted or time.monotonic()>=self.expires_at: raise LocationPrivacyError("Location consent absent or expired.")
    def revoke(self): self.granted=False
def require_location(consent):
    if consent is None: raise LocationPrivacyError("Explicit current location consent is required.")
    consent.require()
def redact_location(latitude:float,longitude:float,*,precision:int=1):
    if not all(math.isfinite(v) for v in (latitude,longitude)) or not -90<=latitude<=90 or not -180<=longitude<=180: raise ValueError("Invalid coordinates.")
    if not 0<=precision<=3: raise ValueError("Diagnostic precision must be 0..3.")
    return {"latitude":f"{latitude:.{precision}f}","longitude":f"{longitude:.{precision}f}","purpose":"coarse-diagnostic-only"}
