# Unified Field Runtime Diagnostics

`runtime-audit.cjs` is a read-only, dependency-free Node.js health audit for the three local Unified Field services.

## Run

From the repository root:

```powershell
node .\UnifiedField\Diagnostics\runtime-audit.cjs
node --test .\UnifiedField\Diagnostics\runtime-audit.test.cjs
```

The audit sends only HTTP GET requests to loopback `/health` endpoints on ports 18888, 18990, and 18797. It does not send credentials, mutate service state, restart processes, or write telemetry.

A successful health response is not a security attestation. The report deliberately emits separate warnings when MCP shell access is enabled, PeerLink worker isolation is unattested, or orchestrator concurrency is below two. A healthy service can therefore have warnings.

The tool checks endpoint identity and health contracts; it does not prove that all configured roles are running, that workers are isolated, or that multiple models execute concurrently.
