# Public Satellite Metadata + Corridor Aggregate Context Lane

**Owner:** Zach  
**Repository:** HeavenzFire/HeavenzFire  
**Branch:** research/satellite-corridor-aggregate-20261217  
**Purpose:** aggregate_public_context_for_missing_children_accounting  
**Mode:** Offline fixtures / self-hosted / zero-telemetry by design

## Boundary

This is a lawful-public-data research scaffold, not an operational surveillance or search system. It creates two kinds of limited context records:

1. **Public satellite metadata only:** source, verified public license/terms status for metadata-only use, capture time, coarse footprint label, resolution, and SHA-256 provenance fingerprint of the canonical metadata record. No pixels, image files, private imagery, tasking, coordinates, or child-identifying analysis are accepted.
2. **ADS-B/AIS corridor aggregates only:** already-aggregated public-source observation counts by coarse corridor and explicit time bucket (start plus bucket width), with density and small-cell suppression. It does not ingest individual pings, tracks, positions, tail numbers, MMSIs, callsigns, aircraft/vessel IDs, or other individual identifiers. Records with forbidden identifier/track fields are rejected.

## Safety and privacy gates in code

- Fixed purpose: `aggregate_public_context_for_missing_children_accounting`; person tracking, child identification, targeting, and surveillance purposes are rejected.
- Exact allowlisted metadata schemas; imagery must be explicitly metadata-only and pass the public-terms gate.
- ADS-B/AIS input must already be a corridor/time-bucket aggregate. Individual track and identifier fields are rejected.
- Small-cell suppression threshold defaults to 5; suppressed cells expose neither exact count nor density.
- Retention is capped at 30 days; stale and future-dated evidence is rejected.
- Operational use or external sharing fails closed until both human review and licensed-counsel approval are true.
- No network clients, telemetry, analytics, or trackers are included. CI uses offline synthetic fixtures.

## Interpretation restrictions

Corridor aggregates are context only. They are never proof of a child's movement or identity. Satellite imagery metadata cannot identify a child or establish a child's location. ADS-B/AIS have coverage gaps, outages, and possible spoofing or inaccurate reports. Correlation is not causation. No output may be used to target, locate, or track an individual.

## Provenance and licensing

The satellite provenance hash covers only the canonical metadata object, not image content. A hash proves byte stability of that metadata record, not truth, authenticity, ownership, license, or the accuracy of its claims. The code requires a license/terms status gate but does not independently verify a provider's current license; a human must inspect the actual provider terms and record evidence before marking a source as approved.

ADS-B/AIS records must come from a public source whose access and reuse terms have been reviewed. This implementation accepts aggregate fixtures only; it does not fetch, scrape, subscribe to, or contact any provider.

## Offline operation

No external calls are made. Inputs are local fixtures; no analytics or tracking dependencies are added. Any future source adapter must remain disabled by default and undergo separate privacy, legal, and security review.

## Validation limits

Tests are self-authored structural/safety tests. They do not independently validate provider licensing, source completeness, legal compliance, real-world counts, imagery quality, or the truth of any corridor inference. This lane does not alter the original-source hash closure: prior baseline remains 0 of 34 originals hashed unless original bytes are captured and independently verified.


**CI environment note:** The lane code is self-hostable and makes no external calls; its fixtures are offline. The validation workflow currently runs on GitHub-hosted Actions runners. That CI infrastructure is not self-hosted and is not evidence of a self-hosted production deployment. No production deployment was performed.
