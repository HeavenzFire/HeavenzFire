# Zero-telemetry egress gateway

This directory provides a deny-by-default egress policy core, not a transparent OS firewall or proxy listener. Applications must route requests through request().

## Security contract
- Exact hostname allowlist; no wildcard, suffix, IP literal, URL credentials, non-HTTPS, or nonstandard port. Known analytics, telemetry, tracking, beacon, pixel, and collection host labels/path segments are blocked even when mistakenly allowlisted.
- DNS is resolved for every hop. Every answer must be a public IPv4 address. Private, loopback, link-local, multicast, reserved, empty, mixed, and IPv6 answer sets fail closed. IPv6 is intentionally unsupported pending equivalent address-range and transport-pinning coverage.
- The built-in HTTPS transport pins socket lookup to the first validated public IPv4 answer, preserves TLS SNI and certificate verification, disables automatic redirects, applies a timeout, and enforces the response-byte limit. An optional injected transport is available for tests or controlled integrations and MUST honor the same pinned-address contract.
- Only GET/HEAD are allowed; request bodies and URL query strings are denied by default to reduce URL-based exfiltration. Only Accept is forwarded. Cookies, authorization, referer, user-agent, arbitrary headers, and response Set-Cookie are not forwarded.
- Redirects are manual and every hop repeats allowlist, DNS, query-string, and tracking-destination validation.
- Local audit events contain only sequence, outcome, fixed reason code, and hash-chain fields. No URL, path, query, IP, headers, body, or identity is logged. File mode is 0600.
- Hash chaining detects accidental/tamper edits only if a trusted prior hash is retained. A writer with full file access can rewrite the entire chain; protect the directory and anchor the final hash externally for stronger evidence.

## Adapter contract
The default adapter uses Node's HTTPS client with a pinned lookup callback and certificate verification. If a custom transport is injected, it must connect only to one of pinnedAddresses, preserve TLS SNI and certificate verification for servername, enforce maxResponseBytes, and never auto-follow redirects. The gateway cannot prove the internals of a custom adapter.

## Validation
Run: node --test UnifiedField/EgressGateway/egress-gateway.test.cjs

Tests use injected DNS and transport doubles. They prove policy decisions and measured counters, not live-network enforcement or OS-level firewall coverage.
