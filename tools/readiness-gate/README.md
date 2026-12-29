# Launch readiness gate

Zero third-party dependencies (Node.js 18+). Offline, read-only; does not call GitHub, alter workflows, cancel runs, access secrets, or spend funds.

\`\`\`sh
node tools/readiness-gate/readiness-gate.cjs --queue queue.json --receipts receipts.json --sandbox sandbox.json --output readiness.json
node tools/readiness-gate/readiness-gate.cjs --verify readiness.json
node --test tools/readiness-gate/readiness-gate.test.cjs
\`\`\`

Inputs are the queue-drain schema \`heavenzfire.queue-drain.receipt.v1\`, run receipts \`heavenzfire.run-receipt-collector.v1\`, and sandbox evidence \`heavenzfire.sandbox-evidence.v1\`. Queue and receipt inputs require valid SHA-256 integrity seals. Sandbox may include a seal; when present it is checked. Queue runs use \`priority\` and boolean \`stale\`; P0 stale count must be zero. Every completed P0 receipt must be valid. Sandbox evidence must contain at least 10,000 passing rows (or a consistent total/passed/failed summary) and zero failures.

Statuses: PASS (all gates satisfied), HOLD (input absent or sandbox sample below 10,000), FAIL (bad digest/schema, stale P0, invalid P0 receipt, or failed sandbox test). Exit codes: 0 PASS, 1 HOLD, 2 FAIL or invalid CLI/input/report. Canonical JSON key sorting and SHA-256 make the report digest deterministic; no wall-clock fields are included.
