# Launch evidence aggregator

Zero third-party dependencies; Node.js 18+ and built-in modules only. Offline and read-only: no GitHub calls, workflow mutation/cancellation, credentials, or spending.

\`\`\`sh
node tools/launch-evidence/launch-evidence.cjs --queue queue-receipt.json --receipts run-receipts.json --sandbox sandbox-evidence.json --repo HeavenzFire/HeavenzFire --branch hardbake/local-orchestrator-dots --output launch-evidence.json
node tools/launch-evidence/launch-evidence.cjs --verify launch-evidence.json
node --test tools/launch-evidence/launch-evidence.test.cjs
\`\`\`

Inputs: queue schema \`heavenzfire.queue-drain.receipt.v1\`; completed P0 receipt schema \`heavenzfire.run-receipt-collector.v1\`; sandbox schema \`heavenzfire.sandbox-evidence.v1\` with \`results\`, \`tests\`, or \`paths\` arrays containing \`passed: true\` records. Sandbox summary \`total/passed/failed\` is also accepted. If sandbox integrity is present it is verified.

Queue and receipt SHA-256 values are checked. Invalid P0 receipts, failed sandbox paths, malformed/mismatched digests, or inconsistent receipt counts are red. Missing inputs and stale queue entries are amber. All valid inputs without warnings are green. Findings/warnings are sorted and final SHA-256 covers canonical JSON excluding \`integrity\`.

Exit codes: \`0\` green, \`1\` amber, \`2\` red or invalid input/report. Source signatures remain verified by their originating collectors.
