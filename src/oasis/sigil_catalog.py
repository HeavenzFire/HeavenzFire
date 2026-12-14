"""Read-only, provenance-aware access to the HeavenzFire sigil registry.

SVGs are not ingested as raster images by OASISBridge. This catalog is a
separate local asset resolver and performs no network access or writes.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

REGISTRY_ID = "HF-SIGIL-REGISTRY-W3-1"
DEFAULT_REGISTRY = Path(__file__).resolve().parents[2] / "docs" / "identity" / "sigils" / "registry.json"


class SigilCatalogError(ValueError):
    """Raised when the sigil manifest or an asset violates its contract."""


class SigilCatalog:
    def __init__(self, registry_path: Path | str | None = None):
        self.registry_path = Path(registry_path or DEFAULT_REGISTRY).expanduser().resolve(strict=True)
        self.asset_root = (self.registry_path.parent / "assets").resolve(strict=True)
        payload = json.loads(self.registry_path.read_text(encoding="utf-8"))
        if payload.get("registry_id") != REGISTRY_ID or payload.get("schema_version") != "1.0.0":
            raise SigilCatalogError("unsupported sigil registry")
        records = payload.get("sigils")
        if not isinstance(records, list):
            raise SigilCatalogError("sigils must be an array")
        self._records: dict[str, dict[str, Any]] = {}
        for record in records:
            sid = record.get("id") if isinstance(record, dict) else None
            if not isinstance(sid, str) or not re.fullmatch(r"[a-z0-9-]+", sid):
                raise SigilCatalogError("invalid canonical sigil ID")
            if sid in self._records:
                raise SigilCatalogError(f"duplicate canonical sigil ID: {sid}")
            if record.get("asset") != f"assets/{sid}.svg":
                raise SigilCatalogError(f"unexpected asset mapping: {sid}")
            self._records[sid] = dict(record)

    @property
    def registry_id(self) -> str:
        return REGISTRY_ID

    def list(self) -> tuple[dict[str, Any], ...]:
        return tuple(dict(item) for item in self._records.values())

    def get(self, canonical_id: str) -> dict[str, Any]:
        try:
            return dict(self._records[canonical_id])
        except KeyError as exc:
            raise KeyError(f"unknown canonical sigil: {canonical_id}") from exc

    def read_svg(self, canonical_id: str) -> str:
        self.get(canonical_id)
        candidate = self.asset_root / f"{canonical_id}.svg"
        if candidate.is_symlink():
            raise SigilCatalogError("symlinked sigil assets are prohibited")
        asset = candidate.resolve(strict=True)
        if asset.parent != self.asset_root:
            raise SigilCatalogError("sigil asset escapes its registry asset directory")
        svg = asset.read_text(encoding="utf-8")
        if not svg.startswith("<svg ") or 'viewBox="0 0 100 100"' not in svg:
            raise SigilCatalogError("invalid SVG root or viewBox")
        if re.search(r"<script|href=|<image|foreignObject", svg, re.I):
            raise SigilCatalogError("active or external SVG content is prohibited")
        return svg
