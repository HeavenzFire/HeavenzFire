"""Deterministic, local-only Osiris chamber composed over OASIS assets.

This module provides a structured experience contract, not a live model,
historical reconstruction, image renderer, or metaphysical claim.
"""
from __future__ import annotations

from .experience import OASISExperience


class OsirisChamber:
    """Expose a bounded symbolic chamber backed by verified local OASIS assets."""

    SCHEMA = "heavenzfire.oasis.osiris-chamber.v1"
    _STAGES = (
        ("threshold", "Threshold", "Enter the chamber; no external identity or service is invoked."),
        ("mirrors", "Mirrors", "Review reflections as symbolic metadata, not claims about a person."),
        ("threads", "Threads", "Reassemble the selected local asset context from its provenance."),
        ("weighing", "Weighing", "Compare claims with recorded evidence; unknown remains unknown."),
        ("return", "Return", "Leave with the verified local asset references and integrity status."),
    )

    def __init__(self, experience: OASISExperience):
        if not isinstance(experience, OASISExperience):
            raise TypeError("experience must be an OASISExperience")
        self.experience = experience

    def status(self) -> dict[str, object]:
        """Return declared capabilities; this is not a live health assertion."""
        return {
            "schema": self.SCHEMA,
            "mode": "local-only",
            "network_access_by_chamber": False,
            "telemetry": False,
            "external_identity": False,
            "live_model": False,
            "renderer": False,
            "asset_source": "OASISExperience",
            "verified_open_required": True,
        }

    def manifest(self) -> dict[str, object]:
        """Return a fresh, deterministic symbolic experience manifest."""
        return {
            **self.status(),
            "stages": [
                {"id": stage_id, "label": label, "description": description}
                for stage_id, label, description in self._STAGES
            ],
            "symbolism": {
                "mirrors": "reflection",
                "threads": "reassembly",
                "weighing": "claims-versus-evidence",
                "glyph_exactness": "unverified",
            },
        }

    def wall(
        self, *, limit: int = 48, offset: int = 0, tag: str | None = None
    ) -> list[dict[str, object]]:
        """Return bounded OASIS asset metadata without exposing cache paths."""
        return self.experience.wall(limit=limit, offset=offset, tag=tag)

    def search(
        self,
        query: str = "",
        *,
        media_type: str | None = None,
        tag: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> list[dict[str, object]]:
        """Search the same local OASIS index used by the host experience."""
        return self.experience.search(
            query, media_type=media_type, tag=tag, limit=limit, offset=offset
        )

    def open_verified(self, image_id: str):
        """Open the exact hash-verified local handle; never return a raw path."""
        return self.experience.open_verified(image_id)

    def verify_cache(self, *, repair: bool = False):
        """Delegate cache verification; repair only follows OASIS bridge policy."""
        return self.experience.verify_cache(repair=repair)
