# Telemetry-free local aggregate analytics

**Status:** branch implementation; no merge to \`main\`.

## Contract

- Analytics are opt-in at the call site: nothing is collected unless local code explicitly calls \`record\`.
- The API accepts only a fixed event-name allowlist and a timestamp. It has no user, device, account, session, IP, URL, page, prompt, content, or arbitrary-dimension fields.
- Only UTC-day buckets and fixed integer counters are retained in the in-memory projection. No event-level analytics history is created.
- Unknown event kinds are ignored during ledger projection. Identifiers, actors, summaries, source URLs, and artifact hashes are never copied into analytics output.
- Snapshot import validates schema, day keys, event names, and non-negative safe-integer counts.
- Ledger projection first verifies the existing FieldCore hash chain, then projects allowlisted event kinds. It is read-only and performs no network access.
- No SDK, cookie, pixel, beacon, browser storage, remote collector, background uploader, or external analytics dependency is used.

## API

Node.js 20+; CommonJS:

\`\`\`js
const { LocalAggregateAnalytics, projectEvidenceLedger } = require('./local-aggregate-analytics.cjs');
const analytics = new LocalAggregateAnalytics();
analytics.record('task_completed', new Date());
const localSummary = analytics.snapshot();
const ledgerSummary = projectEvidenceLedger(process.env.HF_EVIDENCE_LEDGER_FILE);
\`\`\`

Allowed names: \`task_completed\`, \`task_failed\`, \`model_request_completed\`,
\`model_request_failed\`, \`cache_hit\`, \`cache_miss\`, and \`policy_denied\`.

Snapshots are plain local data returned to the caller. The module does not write,
export, transmit, or persist snapshots automatically. Any caller-selected
persistence must remain local and enforce its own access controls.

## Verification

\`\`\`powershell
node --check .\\UnifiedField\\Analytics\\local-aggregate-analytics.cjs
node --test .\\UnifiedField\\Analytics\\local-aggregate-analytics.test.cjs
\`\`\`

Source-level absence of network APIs is not packet-capture proof of zero egress
for a complete application. The host application, dependencies, browser,
operating system, DNS, and deployment path require separate runtime egress
verification. This module itself has no outbound transport code.

## Boundaries

This is aggregate operational counting, not user behavior analytics, profiling,
attribution, experimentation, or cross-device measurement. Counts are not
evidence of unique users or unique tasks. The in-memory store is process-local;
it is not a distributed counter or concurrent multi-process database.
