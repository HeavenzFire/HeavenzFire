# HeavenzFire Sovereign Search (W5-2)

A local-first search foundation for HeavenzFire. The default query path is the local index. External metasearch is disabled unless the user explicitly enables a named adapter and accepts query egress to that provider.

## Privacy contract

- No analytics, advertising, telemetry, tracking pixels, cookies, or third-party scripts.
- No query persistence by default. Search terms are not written to the index or an event log.
- Local documents and index remain on the user's device.
- External adapters are opt-in and must disclose the provider and that the query leaves the device. "Zero tracking" cannot be guaranteed for a third-party provider; the UI must say so.
- Do not proxy, crawl, or index origins without authorization. Crawl only configured allowlisted origins and obey robots.txt, rate limits, content-type limits, and applicable terms.
- No credentialed URLs, private-network targets, or redirect-based scope escapes.

## Initial implementation

- `models.py`: immutable document/provenance records and URL validation.
- `adapters.py`: explicit-consent metasearch adapter registry.
- `crawler_policy.py`: origin allowlist and crawl admission policy; not a general-purpose fetcher.
- `index.py`: local SQLite FTS5 index and deterministic result records.
- `tests/`: policy, privacy-default, provenance, and index regression tests.

Python 3.11+; standard library only. SQLite must be built with FTS5 enabled.

## Run

```powershell
cd sovereign-search`npython -m unittest discover -s tests -v
```

## Evidence model

Every indexed document carries a canonical URL, retrieval timestamp, source label, and SHA-256 digest of the captured text. Results expose these fields so a caller can render source citations and distinguish local captures from metasearch results. A digest proves byte identity of the captured text, not truth or authenticity of the publisher.

## Current boundary

This branch establishes a tested-by-design foundation, not a production web-scale crawler or a complete search UI. The crawler policy is an admission gate only; an HTTP fetcher, HTML extraction pipeline, scheduler, language-aware tokenizer, advanced ranking, and UI are separate follow-on modules.
