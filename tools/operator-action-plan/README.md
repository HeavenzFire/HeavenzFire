# Operator action-plan generator

Zero third-party dependencies; Node.js 18+ and built-in modules only. Offline and read-only. Consumes a verified \`heavenzfire.launch-readiness.v1\` verdict and produces a deterministic operator action plan. It does not call GitHub, mutate workflows, access secrets, cancel runs, or spend funds.

\`\`\`sh
node tools/operator-action-plan/operator-action-plan.cjs --readiness readiness.json --output operator-action-plan.json
node tools/operator-action-plan/operator-action-plan.cjs --verify operator-action-plan.json
node --test tools/operator-action-plan/operator-action-plan.test.cjs
\`\`\`

PASS produces one confirmation action. HOLD creates stable P0 remediation actions for missing evidence or an undersized sandbox sample. FAIL creates stable P0 remediation actions for stale P0 queue items, invalid receipts, sandbox failures, and malformed evidence. Duplicate signals collapse into one action; action order is priority then stable action ID. Unknown blockers fail safe to an inspect action.

The plan binds to the exact readiness verdict SHA-256. Canonical JSON and SHA-256 make repeated output deterministic; no timestamps or environment-specific values are included. The plan verifier checks schema, digest, action shape, unique IDs, and status/action consistency.

Exit codes: 0 PASS, 1 HOLD, 2 FAIL or invalid input/report.