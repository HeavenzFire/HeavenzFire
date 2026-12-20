# HeavenzFire AI Registry Bus 0.1.3

Dependency-free local MCP server for one AI registry and a common message bus. Runtime: Node.js >=20; built and tested with Node v22.16.0, npm 10.9.2. No third-party runtime dependencies.

## Quickstart

Requirements: Node.js 20 or newer.

```bash
cd UnifiedField/AIRegistryBus
npm test
npm run check
npm start
```

The MCP server uses stdio. Configure the host with `mcp.json`; do not expose it on a network interface.

## Architecture
- Registry importer: JSON/CSV parsing, normalization, schema-equivalent validation, secret-field rejection, id dedupe, conflict reporting, dry-run diff, exact counters.
- Equation intake/verifier: append-only JSONL, SHA-256 provenance hash, safe recursive-descent arithmetic parser (no eval), SI base-dimension vectors, bounds and numeric checks.
- Council bus: common envelope, pub/sub handlers, required acknowledgements, bounded exponential retry, dead-letter queue, message-id idempotency. LocalOrchestrator, FieldCore and Council adapters bind through recipient handlers.
- GitHub sync planner: file byte/hash manifest; refuses main/master, merge and force-push. Always dry-run; no network write.

## Rollout
1. Register LocalOrchestrator, FieldCore and Council as component records; register each actual model endpoint separately when discovered.
2. LocalOrchestrator remains the task/dependency scheduler and publishes typed task envelopes.
3. FieldCore applies its existing policy/admission checks and acknowledges results. Council receives proposal/review topics and acknowledges deliberation records. The bus does not bypass existing approvals.
4. Add AI providers to the same registry; endpoints are non-secret and credentials are referenced only by environment-variable name.
5. Ingest equations from AI Studio as received. Do not fabricate harvested records; synthetic fixtures are test-only.
6. Start in shadow mode, then enable one recipient/topic at a time while comparing IDs and acknowledgements.

## Rollback
Disable the adapter at the caller, route tasks through the existing LocalOrchestrator path, stop consuming new topics, retain append-only harvest/dead-letter logs, and restore the last registry snapshot. Never rewrite historical equation records.

## Tools
- registry_import: {input, format?, existing?, dryRun?}
- equation_register_verify: {equation, logPath}; equation fields include id, source "AI Studio", raw_text, normalized_form, variables (unit + dimension), expected_dimension, sample_points, optional limits, provenance.
- council_bus_publish: {envelope, handlers, maxAttempts?}; recipient handlers are async functions returning true or {ack:true}.
- github_sync_plan: {root, files, branch, baseBranch?}; dry-run only.
- service_intake_validate: validates a public-page review intake; no network access.
- payment_status_record: validates an operator-entered payment status; it does not connect to PayPal or verify funds.

No credentials are embedded. Local MCP requires read access to selected import/manifest paths and write access only to the operator-selected equation JSONL path.
