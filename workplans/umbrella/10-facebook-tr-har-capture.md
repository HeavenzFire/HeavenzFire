# Facebook /tr HAR capture — reproducible evidence protocol

Repository: HeavenzFire/HeavenzFire
Branch: evidence/facebook-tr-har-capture-20261216
Base: main
Status: capture plan only; no HAR captured and no blocking claim.

## First build
Define a controlled capture protocol for facebook.com/tr: record browser/version, clean profile, consent/permission state, exact navigation steps, timestamps, request/response metadata, initiator, redirect chain, and capture hashes. Separate observed request facts from inferred ownership/purpose. Redact cookies, authorization headers, tokens, personal identifiers and unrelated browsing. Preserve an original only in owner-controlled secure storage; publish a redacted derivative and manifest.

## Proposed tests
`python -m unittest discover -s evidence/tests -v`

Validate HAR JSON structure, secret redaction, timestamp/order integrity, request deduplication, URL-classification provenance and evidence-manifest hashing.

## Evidence packet
Original HAR hash, redacted derivative hash, capture environment, DevTools export method, request inventory, initiator/response evidence, classification confidence, exclusions and independent replay.

## Limits
A HAR shows browser-observed requests for one controlled session; it does not by itself establish all telemetry, browser-native behavior, server-side processing, or that a request was successfully blocked. No credential capture, third-party account access or unrelated browsing.
