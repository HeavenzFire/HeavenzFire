"""Fail-closed policy primitives; no stream ingest or biometric processing."""
from __future__ import annotations
from dataclasses import dataclass
from datetime import datetime, timezone
from ipaddress import ip_address
from pathlib import Path
from typing import Iterable
from urllib.parse import urlsplit
import json, os

class PolicyError(ValueError):
    """Raised when an operation violates privacy policy."""

@dataclass(frozen=True)
class Camera:
    camera_id: str
    owner_id: str
    stream_url: str
    enabled: bool = True
    def validate(self) -> None:
        if not self.camera_id.strip() or not self.owner_id.strip(): raise PolicyError("camera and owner identifiers are required")
        parsed = urlsplit(self.stream_url)
        if parsed.scheme not in {"rtsp", "rtsps"} or not parsed.hostname: raise PolicyError("only RTSP/RTSPS camera URLs are accepted")
        if parsed.username or parsed.password: raise PolicyError("credentials must not be embedded in camera URLs")
        try: address = ip_address(parsed.hostname)
        except ValueError as exc: raise PolicyError("camera host must be a literal private IP address") from exc
        if not address.is_private or address.is_loopback or address.is_link_local or address.is_multicast: raise PolicyError("camera host must be a private LAN address")

@dataclass(frozen=True)
class Consent:
    camera_id: str
    subject_scope: str
    granted_by: str
    granted_at: datetime
    expires_at: datetime | None = None
    recording_allowed: bool = True
    def active(self, now: datetime) -> bool:
        if not self.camera_id.strip() or not self.subject_scope.strip() or not self.granted_by.strip(): return False
        if self.granted_at.tzinfo is None or (self.expires_at and self.expires_at.tzinfo is None): return False
        return self.recording_allowed and self.granted_at <= now and (self.expires_at is None or now < self.expires_at)

class ConsentLedger:
    """Explicit allow-list. Missing, expired, or malformed consent means deny."""
    def __init__(self, grants: Iterable[Consent] = ()) -> None: self._grants = tuple(grants)
    def permits(self, camera_id: str, subject_scope: str, now: datetime | None = None) -> bool:
        now = now or datetime.now(timezone.utc)
        return any(g.camera_id == camera_id and g.subject_scope == subject_scope and g.active(now) for g in self._grants)

@dataclass(frozen=True)
class NvrPolicy:
    owner_id: str
    retention_days: int = 7
    biometric_identification: bool = False
    local_only: bool = True
    encryption_at_rest_confirmed: bool = False
    def validate(self) -> None:
        if not self.owner_id.strip(): raise PolicyError("owner identity is required")
        if not 1 <= self.retention_days <= 365: raise PolicyError("retention_days must be between 1 and 365")
        if self.biometric_identification: raise PolicyError("facial recognition and biometric identification are prohibited")
        if not self.local_only: raise PolicyError("remote/cloud operation is prohibited")
        if not self.encryption_at_rest_confirmed: raise PolicyError("recording requires operator-confirmed encrypted storage")
    def may_record(self, camera: Camera, ledger: ConsentLedger, subject_scope: str, now: datetime | None = None) -> bool:
        self.validate(); camera.validate()
        if not camera.enabled or camera.owner_id != self.owner_id: return False
        now = now or datetime.now(timezone.utc)
        return any(g.camera_id == camera.camera_id and g.subject_scope == subject_scope
                   and g.granted_by == self.owner_id and g.active(now) for g in ledger._grants)

class EgressPolicy:
    """Default-deny egress decision; only explicitly listed private camera IPs pass."""
    def __init__(self, camera_ips: Iterable[str] = ()) -> None:
        self._allowed = {str(ip_address(item)) for item in camera_ips}
        if any(not ip_address(item).is_private or ip_address(item).is_loopback or ip_address(item).is_link_local for item in self._allowed): raise PolicyError("egress allow-list accepts private LAN camera IPs only")
    def allows(self, host: str) -> bool:
        try: address = ip_address(host)
        except ValueError: return False
        return str(address) in self._allowed

class RetentionManager:
    """Delete expired regular files only beneath a dedicated recording root."""
    def __init__(self, root: str | Path, retention_days: int) -> None:
        if not 1 <= retention_days <= 365: raise PolicyError("retention_days must be between 1 and 365")
        self.root = Path(root).resolve(strict=True)
        if not self.root.is_dir(): raise PolicyError("recording root must be a directory")
        self.retention_days = retention_days
    def prune(self, now: datetime | None = None) -> list[str]:
        now = now or datetime.now(timezone.utc)
        if now.tzinfo is None: raise PolicyError("now must be timezone-aware")
        cutoff = now.timestamp() - self.retention_days * 86400
        removed = []
        for candidate in self.root.rglob("*"):
            if candidate.is_symlink() or not candidate.is_file(): continue
            resolved = candidate.resolve(strict=True)
            if self.root not in resolved.parents: continue
            if resolved.stat().st_mtime < cutoff:
                resolved.unlink(); removed.append(str(resolved.relative_to(self.root)))
        return sorted(removed)

def validate_camera_inventory(cameras: Iterable[Camera], owner_id: str) -> None:
    seen = set()
    for camera in cameras:
        camera.validate()
        if camera.owner_id != owner_id: raise PolicyError("inventory contains a camera not owned by configured owner")
        if camera.camera_id in seen: raise PolicyError("duplicate camera_id")
        seen.add(camera.camera_id)

def write_audit_event(path: str | Path, event: str, camera_id: str, timestamp: datetime | None = None) -> None:
    """Append minimal metadata only; never write stream URLs, names, or image data."""
    if event not in {"recording_started", "recording_stopped", "consent_denied", "retention_pruned"}: raise PolicyError("unsupported audit event")
    if not camera_id or any(ord(ch) < 32 for ch in camera_id): raise PolicyError("invalid camera identifier")
    target = Path(path); target.parent.mkdir(parents=True, exist_ok=True)
    record = {"event": event, "camera_id": camera_id, "timestamp": (timestamp or datetime.now(timezone.utc)).astimezone(timezone.utc).isoformat()}
    flags = os.O_WRONLY | os.O_CREAT | os.O_APPEND | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(target, flags, 0o600)
    with os.fdopen(fd, "a", encoding="utf-8") as handle: handle.write(json.dumps(record, separators=(",", ":")) + "\n")
