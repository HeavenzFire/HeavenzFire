'use strict';
const path = require('node:path');
const { createOrchestrator } = require('./abundance-engine-launch/UnifiedField/LocalOrchestrator/orchestrator.cjs');

const apiToken = process.env.HF_ORCHESTRATOR_API_TOKEN || '';
const approvalKey = process.env.HF_ORCHESTRATOR_APPROVAL_HMAC_KEY || '';
if (apiToken.length < 32 || approvalKey.length < 32) {
  throw new Error('secure_orchestrator_requires_32_character_api_token_and_approval_key');
}
const port = Number(process.env.HF_ORCHESTRATOR_PORT || 18815);
const minFreeMemoryBytes = Number(process.env.HF_ORCHESTRATOR_MIN_FREE_MEMORY_BYTES || 2147483648);
const ledgerPath = process.env.HF_TASK_LEDGER_PATH || path.join(__dirname, 'data', 'loki-staging-v2', 'orchestrator-tasks.jsonl');
const app = createOrchestrator({
  host: '127.0.0.1',
  port,
  apiToken,
  approvalKey,
  minFreeMemoryBytes,
  ledgerPath,
  provider: process.env.HF_ORCHESTRATOR_PROVIDER || 'ollama',
  model: process.env.HF_LOCAL_MODEL || 'heavenzfire-runtime:latest'
});
app.server.listen(port, '127.0.0.1', () => {
  process.stdout.write(JSON.stringify({
    event: 'secure_orchestrator_listening',
    host: '127.0.0.1',
    port,
    authRequired: true,
    approvalScheme: 'HMAC-SHA256-v1',
    minFreeMemoryBytes,
    roles: app.manifest.agents.length,
    maxParallel: app.manifest.maxParallel
  }) + '\n');
});
process.on('SIGINT', () => app.server.close(() => process.exit(0)));
