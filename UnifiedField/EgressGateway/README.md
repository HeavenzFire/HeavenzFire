# Zero-telemetry egress gateway

This directory provides a deny-by-default egress policy core, not a transparent OS firewall or proxy listener. Applications must route requests through request().

## Security contract
- Exact hostname allowlist; no wildcard, suffix, IP literal, URL credentials, non-HTTPS, or nonstandard port.
- DNS is resolved for every hop. Every answer must be a public IPv4 address. Private, loopback, link-local, multicast, reserved, empty, mixed, and IPv6 answer sets fail closed. IPv6 is intentionally unsupported pending equivalent address-range and transport-pinning coverage.
- The injected transport receives pinnedAddresses and servername. It MUST connect to one of those exact addresses while preserving TLS SNI and certificate validation for servername, and MUST disable automatic redirects. Ignoring pinning defeats DNS-rebinding protection; adapter internals cannot be enforced by this module.
- Only GET/HEAD are allowed; request bodies are denied. Only Accept is forwarded. Cookies, authorization, referer, user-agent, arbitrary headers, and response Set-Cookie are not forwarded.
- Redirects are manual and every hop repeats allowlist and DNS validation.
- Local audit events contain only sequence, outcome, fixed reason code, and hash-chain fields. No URL, path, query, IP, headers, body, or identity is logged. File mode is 0600.
- Hash chaining detects accidental/tamper edits only if a trusted prior hash is retained. A writer with full file access can rewrite the entire chain; protect the directory and anchor the final hash externally for stronger evidence.

## Adapter contract
The transport function is mandatory. Implement it with a TLS client that pins its socket lookup to pinnedAddresses[0], retains SNI/certificate checks for servername, enforces maxResponseBytes, and does not auto-follow redirects. This PR deliberately does not ship an unsafe generic fetch fallback.

## Validation
Run: node --test UnifiedField/EgressGateway/egress-gateway.test.cjs

Tests use injected DNS and transport doubles. They prove policy decisions and measured counters, not live-network enforcement or OS-level firewall coverage.
