"""One local-facing composition surface for OASIS library and generation contracts.

This facade deliberately does not create a server, provider, decoder, or network
client. It keeps absolute cache paths out of browse metadata and requires an
explicit provider object for every generation execution.
"""
from __future__ import annotations

from typing import Mapping

from .bridge import OASISBridge
from .generation import GenerationJob, GenerationManager, GenerationProvider


class OASISExperience:
    """Compose local image browsing, verified access, integrity, and job lifecycle."""

    def __init__(self, bridge: OASISBridge, generation: GenerationManager):
        if not isinstance(bridge, OASISBridge):
            raise TypeError("bridge must be an OASISBridge")
        if not isinstance(generation, GenerationManager):
            raise TypeError("generation must be a GenerationManager")
        if generation.bridge is not bridge:
            raise ValueError("generation manager must use the same OASIS bridge")
        self.bridge = bridge
        self.generation = generation

    @staticmethod
    def _asset_view(record) -> dict[str, object]:
        provenance = record.provenance
        sources = provenance.get("sources", [])
        return {
            "image_id": record.image_id,
            "sha256": record.sha256,
            "filename": record.filename,
            "media_type": record.media_type,
            "size_bytes": record.size_bytes,
            "imported_at": record.imported_at,
            "source_count": len(sources) if isinstance(sources, list) else 0,
            "provenance": {
                key: provenance[key]
                for key in (
                    "schema_version",
                    "method",
                    "content_sha256",
                    "media_type_detected_from_signature",
                    "transformations",
                )
                if key in provenance
            },
        }

    def status(self) -> dict[str, object]:
        """Return declared local capabilities; no live service health is implied."""
        return {
            "schema": "heavenzfire.oasis.experience.v1",
            "mode": "local-only",
            "network_access_by_facade": False,
            "telemetry": False,
            "absolute_cache_paths_exposed": False,
            "provider_bundled": False,
            "provider_injection_required": True,
            "provider_policy": {
                "network_policy": "none",
                "data_retention": "none",
            },
            "live_generation": False,
            "image_decoding": False,
        }

    def wall(self, *, limit: int = 48, offset: int = 0, tag: str | None = None) -> list[dict[str, object]]:
        return [self._asset_view(record) for record in self.bridge.wall(limit=limit, offset=offset, tag=tag)]

    def search(
        self,
        query: str = "",
        *,
        media_type: str | None = None,
        tag: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> list[dict[str, object]]:
        records = self.bridge.search(query, media_type=media_type, tag=tag, limit=limit, offset=offset)
        return [self._asset_view(record) for record in records]

    def get(self, image_id: str) -> dict[str, object]:
        return self._asset_view(self.bridge.get(image_id))

    def open_verified(self, image_id: str):
        """Return the bridge context manager; consume its verified open handle."""
        return self.bridge.open_verified(image_id)

    def verify_cache(self, *, repair: bool = False):
        return self.bridge.verify_cache(repair=repair)

    def submit_generation(
        self,
        prompt: str,
        config: Mapping[str, object],
        idempotency_key: str,
    ) -> GenerationJob:
        return self.generation.submit(prompt, config, idempotency_key)

    def get_generation(self, job_id: str) -> GenerationJob:
        return self.generation.get(job_id)

    def run_generation(self, job_id: str, *, provider: GenerationProvider) -> GenerationJob:
        """Run only with an explicitly supplied adapter; no default provider exists."""
        return self.generation.run(job_id, provider)
