# OASIS Bridge

OASIS is a local-first image-library indexing and cache-integrity service. It uses only Python standard-library modules and has no telemetry or network client.

## Quick start

```python
from pathlib import Path
from src.oasis import OASISBridge

bridge = OASISBridge(
    library_roots=[Path.home() / "Pictures"],
    state_dir=Path.home() / ".heavenzfire" / "oasis",
)
records = bridge.scan()
wall = bridge.wall(limit=48)
report = bridge.verify_cache()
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

## Provenance and limitations

The index records source root identity, relative path, filename, file size, mtime, detected media type, SHA-256, import time, and an empty transformation ledger. This version does not parse EXIF/IPTC/XMP, decode pixels, create thumbnails, OCR images, or sanitize SVG. Rendering must use a sandboxed image decoder and a strict local-origin content policy. The signature check identifies formats; it does not prove that a file is fully decodable or harmless.

## Privacy and operations

No network code, analytics, external URL fetches, or telemetry are present. The SQLite index and content cache live under `state_dir`; protect that folder with operating-system local account permissions. The index is rebuildable from source roots. Cache repair never overwrites a source image or accepts a changed source as the same content identity.


## HeavenzFire sigil catalog integration (W3-1)

OASIS exposes `SigilCatalog` as a separate read-only local asset resolver:

    from src.oasis import SigilCatalog
    catalog = SigilCatalog()
    sophia = catalog.get("sophia")
    svg_text = catalog.read_svg("sophia")

The catalog reads the canonical registry manifest and returns provenance-aware metadata plus the exact local SVG master. It performs no network requests and does not ingest SVGs into the raster image index. Asset IDs are canonical slugs; unknown IDs, unsafe asset mappings, external references, active SVG content, and symlinked asset files are rejected.

Run its tests with:

    python -m unittest tests.test_sigil_catalog -v

The OASIS catalog is a consumer adapter, not an SVG sanitizer or renderer. Rendering is performed by the isolated validation workflow; any user-supplied SVG still requires a separate sandboxed decoder and policy.
