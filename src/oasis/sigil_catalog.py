"""Read-only, provenance-aware access to the W3-2 sigil registry."""
from __future__ import annotations
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

REGISTRY_ID = "HF-SIGIL-REGISTRY-W3-2"
DEFAULT_REGISTRY = Path(__file__).resolve().parents[2] / "docs" / "sigils" / "registry.json"
SVG_NS = "{http://www.w3.org/2000/svg}"

class SigilCatalogError(ValueError):
    """Raised when the sigil manifest or an asset violates its contract."""

class SigilCatalog:
    """Resolve local SVG masters without network access or glyph generation."""
    def __init__(self, registry_path: Path | str | None = None):
        self.registry_path = Path(registry_path or DEFAULT_REGISTRY).expanduser().resolve(strict=True)
        self.asset_root = (self.registry_path.parent / "assets").resolve(strict=True)
        payload = json.loads(self.registry_path.read_text(encoding="utf-8"))
        if payload.get("registryId") != REGISTRY_ID or payload.get("schemaVersion") != "1.0.0":
            raise SigilCatalogError("unsupported sigil registry")
        collections = payload.get("collections")
        if not isinstance(collections, list):
            raise SigilCatalogError("collections must be an array")
        self._records: dict[str, dict[str, Any]] = {}
        for collection in collections:
            if not isinstance(collection, dict) or not isinstance(collection.get("records"), list):
                raise SigilCatalogError("invalid collection")
            for record in collection["records"]:
                sid = record.get("id") if isinstance(record, dict) else None
                if not isinstance(sid, str) or not re.fullmatch(r"[a-z0-9]+(?:[.-][a-z0-9]+)*", sid):
                    raise SigilCatalogError("invalid canonical sigil ID")
                if sid in self._records:
                    raise SigilCatalogError(f"duplicate canonical sigil ID: {sid}")
                asset = record.get("artwork", {}).get("svg")
                if asset != f"assets/{sid}.svg":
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
        record = self.get(canonical_id)
        candidate = self.asset_root / f"{canonical_id}.svg"
        if candidate.is_symlink():
            raise SigilCatalogError("sigil asset must not be a symlink")
        asset = candidate.resolve(strict=True)
        if asset.parent != self.asset_root:
            raise SigilCatalogError("sigil asset escapes its registry asset directory")
        svg = asset.read_text(encoding="utf-8")
        try:
            root = ET.fromstring(svg)
        except ET.ParseError as exc:
            raise SigilCatalogError(f"malformed SVG: {canonical_id}") from exc
        if root.tag != SVG_NS + "svg" or root.attrib.get("viewBox") != "0 0 100 100":
            raise SigilCatalogError("invalid SVG root or viewBox")
        if len(root) != 1 or root[0].tag != SVG_NS + "path":
            raise SigilCatalogError("expected one SVG path")
        if root[0].attrib.get("d") != record.get("artwork", {}).get("geometry", {}).get("path_d"):
            raise SigilCatalogError("SVG path differs from registry geometry")
        if re.search(r"<script|href=|<image|foreignObject|on[a-z]+\\s*=", svg, re.I):
            raise SigilCatalogError("active or external SVG content is prohibited")
        return svg
