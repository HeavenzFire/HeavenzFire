# Browser Intelligence: CDP schema-only observer

## Scope
The first adapter is read-only and local. It records page target origin, frame origins, storage usage/quota, IndexedDB database/object-store/index schemas, and service-worker origins. It does **not** read cookies, request/response headers or bodies, localStorage/sessionStorage values, IndexedDB records, page text, form values, page globals, or authentication material.

The collector caps each evidence record at 64 KiB and each snapshot batch at 2 MB, matching the importer limits. Oversized per-target schemas become a bounded `target_snapshot_too_large` observation error; oversized batches fail closed. The importer accepts only the explicit heavenzfire.browser-evidence.v1 schema. Unknown fields fail closed. Evidence is normalized into the Knowledge Fabric SQLite corpus and recorded in its hash-chained ledger. This first slice does not claim request-level network tracing, WebSocket payload capture, service-worker source inspection, or a live browser run.

## Run
Use a dedicated Chrome profile with no personal signed-in sessions. Start Chrome with remote debugging bound to loopback, for example:

    $profile = Join-Path $env:TEMP 'hf-cdp-observer-profile'
    Start-Process chrome -ArgumentList @('--remote-debugging-address=127.0.0.1','--remote-debugging-port=9222',"--user-data-dir=$profile")

Open only sites you are authorized to inspect. From the repository root:

    cd UnifiedField/BrowserBridgeMV3
    npm ci
    node cdp-observer.cjs --output .\browser-evidence.jsonl --max-targets 20

The output file is created with exclusive-create semantics; an existing file is never overwritten. The observer only connects to a loopback HTTP discovery endpoint and loopback ws:// CDP endpoint. CDP itself is a privileged browser-control interface: do not expose port 9222 to a LAN or the internet.

The existing BrowserBridge MCP server also exposes capture_browser_evidence (maxTargets 1..40), which calls this same CDP adapter. Pass its returned records directly to Knowledge Fabric's ingest_browser_evidence_records MCP tool; alternatively, use the CLI JSONL output and ingest_browser_evidence file tool. Both ingestion paths validate the exact schema, reject extra/private fields, persist deterministic chunks, and append hash receipts to the local evidence ledger.

## Evidence boundaries
- CDP snapshot + mocked protocol tests are not a live Chrome validation.
- Schema metadata can still reveal application structure; use a dedicated profile and inspect the output before ingestion.
- Browser target origin and IndexedDB schema are observations, not proof of application data semantics or server-side source of truth.
- No telemetry or external network calls are introduced by the adapter; CDP endpoint is loopback-only.
