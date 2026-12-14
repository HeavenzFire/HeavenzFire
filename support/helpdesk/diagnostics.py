"""Privacy-safe diagnostics: allowlist-only collection, never upload."""
from __future__ import annotations
import json
import os
import platform
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SECRET_PATTERNS = [
    re.compile(r"(?i)(authorization\s*[:=]\s*)(?:bearer\s+)?[^\s,;]+"),
    re.compile(r"(?i)((?:api[_-]?key|token|password|passwd|secret)\s*[:=]\s*)[^\s,;]+"),
    re.compile(r"(?i)(-----BEGIN [A-Z ]*PRIVATE KEY-----)[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----)"),
    re.compile(r"(?i)https?://[^/@\s:]+:[^/@\s]+@"),
]

def redact_text(value: str) -> str:
    """Redact common secret forms from user-supplied diagnostic text."""
    if not isinstance(value, str):
        raise TypeError("diagnostic text must be a string")
    result = value
    for pattern in SECRET_PATTERNS:
        result = pattern.sub(lambda m: (m.group(1) + "[REDACTED]") if m.lastindex else "[REDACTED]", result)
    return result

def build_bundle(*, app_version: str = "unknown", include_process_env: bool = False,
                 extra_text: str = "") -> dict[str, Any]:
    """Collect coarse runtime facts; environment collection exports presence only."""
    bundle: dict[str, Any] = {
        "schema": "heavenzfire.diagnostics.v1",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "application": {"name": "HeavenzFire Helpdesk", "version": redact_text(app_version)[:80]},
        "runtime": {"os_family": platform.system(), "os_release_major": platform.release().split(".")[0],
                    "python_major_minor": f"{sys.version_info.major}.{sys.version_info.minor}"},
        "privacy": {"network_requests": 0, "automatic_upload": False,
                    "environment_included": bool(include_process_env)},
    }
    if include_process_env:
        safe_keys = {"PATH", "PYTHONPATH", "VIRTUAL_ENV"}
        bundle["environment_presence"] = {key: key in os.environ for key in sorted(safe_keys)}
    if extra_text:
        bundle["operator_notes"] = redact_text(extra_text)[:4000]
    return bundle

def write_bundle(bundle: dict[str, Any], destination: str | Path) -> Path:
    target = Path(destination).expanduser()
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists() and target.is_symlink():
        raise ValueError("diagnostics destination must not be a symlink")
    encoded = json.dumps(bundle, indent=2, sort_keys=True, ensure_ascii=False) + "\n"
    fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as stream:
        stream.write(encoded)
        stream.flush()
        os.fsync(stream.fileno())
    return target
