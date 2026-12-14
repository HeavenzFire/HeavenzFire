# HeavenzFire Sovereign Maps

Provider-neutral, local-first mapping foundation. This library does not claim that a tile server, router, geocoder, or offline cache is already deployed.

## Delivered in this slice
- Standard Web Mercator XYZ tile math and bounded tile enumeration.
- Tile provider metadata requires attribution and license declarations.
- HTTPS endpoints; HTTP only for loopback development.
- Explicit Nominatim-compatible geocoding and OSRM-compatible route URL builders.
- Purpose-specific, short-lived location consent and coarse diagnostic redaction.
- Offline pack preparation bounded by 5,000 tiles and a byte budget. It requires injected authenticated encryption and refuses plaintext output.
- No network calls on import; no telemetry, analytics, SDK, or background location polling.

## Local-first deployment
1. Run a self-hosted OSM tile service or choose a provider whose terms permit the use case.
2. Run a self-hosted Nominatim-compatible geocoder and OSRM, Valhalla, or GraphHopper router for fully local lookups.
3. Keep endpoints in local configuration, never source control.
4. Request location only at the user action that needs it. Never persist precise coordinates in logs, analytics, crash reports, or ledger events.
5. Inject an audited AEAD implementation (AES-GCM or XChaCha20-Poly1305); keep keys in the local vault. This core intentionally ships no home-grown cryptography.
6. Preserve attribution and license metadata with every pack. OSM data is generally ODbL-licensed; tile-hosting terms are separate. Do not bulk-download from the public OSM standard tile service; use a permitted provider or self-hosted renderer and obey caching/rate limits.

## API
- tile_for_coordinate(lat, lon, zoom) returns an XYZ tile.
- enumerate_tiles(bounds, min_zoom, max_zoom, max_tiles) returns a bounded tile set.
- geocode_url(geocoder, query, consent) returns a request URL; caller performs I/O.
- route_url(router, [(lon, lat), ...], consent) returns an OSRM-compatible URL.
- build_offline_pack(provider, tiles, fetch, encrypt, ...) returns encrypted bytes and a provenance manifest. Caller owns throttling, persistence, decryption/import validation, and key lifecycle.

Valhalla and GraphHopper require provider-specific serializers; Router is the adapter boundary, not a claim that those adapters are implemented. A native map UI, live providers, and a deployed offline sync service are not included in this slice.

## Tests
Run: python -m unittest discover -s UnifiedField/SovereignMaps/tests -v
Tests use synthetic bytes only; they do not contact public services or validate production encryption.
