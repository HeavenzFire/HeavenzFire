# OASIS Bridge

OASIS is a local-first image-library indexing and cache-integrity service. It uses only Python standard-library modules and has no telemetry or network client.

## Quick start

```python
from pathlib import Path
from src.oasis import OASISBridge, OASISExperience, OsirisChamber
from src.oasis.generation import GenerationManager

library = Path.home() / "Pictures"
state = Path.home() / ".heavenzfire" / "oasis"
bridge = OASISBridge(library_roots=[library], state_dir=state / "bridge")
generation = GenerationManager(bridge, library, state / "generation")
experience = OASISExperience(bridge, generation)
osiris = OsirisChamber(experience)

assets = osiris.wall(limit=48)
manifest = osiris.manifest()
integrity = osiris.verify_cache()
```

Only explicitly configured existing directories are indexed. Symlinks are skipped, source files are never modified, and only recognized raster signatures (JPEG, PNG, GIF, WebP, BMP, TIFF) are ingested. Extensions are not trusted.

## UI/API integration contract

- `scan()` populates the local SQLite index.
- `search()` provides deterministic text/type/tag filtering and bounded paging.
- `wall()` provides paginated records for an in-room image-wall component.
- `get()` resolves a stable content identity.
- `open_verified()` yields the same already-open file handle after type, size, and SHA-256 verification, avoiding a check-then-open race. Prefer it over returning a path.
- `tag()` assigns a local tag.
- `verify_cache()` detects missing/corrupt cache objects; `repair=True` rebuilds only from an unchanged, hash-matching source file.
- `export_manifest()` emits portable provenance without absolute machine paths.

`cache_path` is a local filesystem path, not a public URL. A host application must map it through an authenticated local-only asset route. Do not expose the cache directory as a directory listing or bind it to a public interface.

## Osiris chamber composition

`OsirisChamber` is an executable, deterministic experience contract composed over an existing `OASISExperience`. Its manifest defines five symbolic stages (threshold, mirrors, threads, weighing, return); its asset wall, search, verified-open, and cache-integrity operations delegate to the same OASIS instance. It returns metadata and verified file handles, not rendered pixels or a browser UI.

The chamber is deliberately honest about its limits: it has no live model, renderer, external identity, network client, or telemetry. Its symbolism is an authored metaphor, not a historical reconstruction or a claim about any real person. Glyph exactness remains unverified. A host UI may render the manifest, but must preserve OASIS's authenticated local-only asset boundary.

## Provenance and limitations

The index records source root identity, relative path, filename, file size, mtime, detected media type, SHA-256, import time, and an empty transformation ledger. This version does not parse EXIF/IPTC/XMP, decode pixels, create thumbnails, OCR images, or sanitize SVG. Rendering must use a sandboxed image decoder and a strict local-origin content policy. The signature check identifies formats; it does not prove that a file is fully decodable or harmless.

## Privacy and operations

No network code, analytics, external URL fetches, or telemetry are present. The SQLite index and content cache live under `state_dir`; protect that folder with operating-system local account permissions. The index is rebuildable from source roots. Cache repair never overwrites a source image or accepts a changed source as the same content identity.

## Local generation job lifecycle

`src/oasis/generation.py` adds a provider-neutral local job coordinator. It persists queued/running/succeeded/failed/cancelled states in a local SQLite database, freezes each request's canonical configuration snapshot, enforces idempotency-key collision checks, supports explicit retry of failed jobs and cancellation of queued jobs, validates image signatures and output size, writes output atomically beneath an explicitly configured library root, and imports the result through `OASISBridge` for SHA-256 indexing/cache integrity.

No generation provider, network client, credentials, telemetry, or remote URL import is bundled. A host must explicitly inject a provider adapter; the included fake provider is test-only. The orchestrator itself performs no network access. Running jobs found after process restart are marked failed with an `interrupted` code and require explicit retry. Cancellation is only supported while queued; synchronous provider calls cannot be interrupted once running.

## Provider adapter contract hardening

The `GenerationProvider` protocol requires `provider_id`, `provider_version`, `network_policy`, `data_retention`, and `generate(prompt, config) -> GeneratedAsset`. The current local runner accepts only `network_policy="none"` and `data_retention="none"`; it rejects other declarations before changing a queued job to running. Those declarations are recorded in local provenance. This is an adapter declaration gate, not OS-level egress enforcement; self-hosted deployment must still enforce default-deny outside this process. A remote provider adapter remains intentionally blocked until a separately reviewed host-enforced allowlist, provider data-processing terms, deletion/retention behavior, and explicit user approval exist.

## Unified local experience facade

`OASISExperience` composes the existing local image bridge and durable generation-job manager behind one host-facing object. It provides bounded asset search/wall metadata, verified-open handles, cache-integrity reports, and generation submit/get/run operations. Returned asset metadata deliberately omits absolute cache paths; callers that need bytes must consume the verified open handle.

The facade has no default provider, network client, or telemetry. Generation execution requires an explicitly injected adapter that declares both `network_policy="none"` and `data_retention="none"`. The repository's fake provider exists only in tests. This facade is a local integration contract, not a UI/API server, image decoder, live model, or production generation provider.

The source and tests are local-only. The host application must keep its control server bound to loopback, enforce default-deny egress outside this process, and require explicit user consent before any future provider is considered.

Run all local OASIS tests:

```sh
python -m unittest discover -s tests -p 'test_oasis_*.py' -v
```
