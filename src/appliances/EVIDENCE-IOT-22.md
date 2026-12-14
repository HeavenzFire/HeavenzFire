# IOT-22 Evidence Record

- Repository: \`HeavenzFire/HeavenzFire\`
- Worker branch: \`fractal/iot-22-local-appliances-20261214\`
- Base: \`main\`
- Scope: local appliance monitoring and narrowly gated control; Zach-owned devices only.
- Implementation: registry validation, metadata-only telemetry normalization, freshness labels, noncritical safe-off approval staging, automated unit tests.
- Safety: no network discovery; no vendor cloud; no outbound connection code; no remote start/on API; no control for refrigeration, freezer, medical, life-safety, cooking, laundry, water-leak protection, or heating-protection categories.
- Human gate: control requests are submitted to Home Bridge \`requestActuation\`; this module does not execute commands.
- Validation planned: \`npm test\` in \`src/appliances\`; CI job records the observed result.
- Not verified by this worker: physical device operation, Home Assistant credentials/configuration, local network isolation, electrical safety, or hardware-in-loop behavior.
- Acceptance: pending CI result, Muse verification, and Zach approval. Do not merge to \`main\` without those approvals.
