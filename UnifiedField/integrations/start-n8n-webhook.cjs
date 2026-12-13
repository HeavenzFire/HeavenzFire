'use strict';

const path = require('node:path');
const { OfflineTaskJournal } = require('../QuantumLab/uf-bridge-journal.cjs');
const { createFileIdempotencyStore, startN8nWebhookServer } = require('./n8n-webhook-adapter.cjs');
const { createN8nJournalDispatcher } = require('./n8n-journal-dispatcher.cjs');

async function main() {
  const token = process.env.HEAVENZFIRE_N8N_WEBHOOK_TOKEN;
  const stateDir = process.env.HEAVENZFIRE_N8N_STATE_DIR;
  if (!token || token.length < 32) throw new Error('HEAVENZFIRE_N8N_WEBHOOK_TOKEN must contain at least 32 characters');
  if (!stateDir) throw new Error('HEAVENZFIRE_N8N_STATE_DIR must be explicitly configured');

  const canonicalStateDir = path.resolve(stateDir);
  const journalPath = process.env.HEAVENZFIRE_N8N_JOURNAL_PATH || path.join(canonicalStateDir, 'tasks.jsonl');
  const journal = new OfflineTaskJournal(journalPath);
  const dispatcher = createN8nJournalDispatcher({ journal });
  const idempotencyStore = createFileIdempotencyStore(path.join(canonicalStateDir, 'idempotency'));
  const started = await startN8nWebhookServer({
    token,
    idempotencyStore,
    initialLogicalTick: journal.inspect().eventCount,
    port: Number(process.env.HEAVENZFIRE_N8N_WEBHOOK_PORT || 11821),
    onTask: packet => dispatcher.enqueue(packet)
  });

  console.log(JSON.stringify({
    event: 'listening',
    service: 'heavenzfire-n8n-webhook',
    host: started.address.address,
    port: started.address.port,
    route: '/webhook/heavenzfire/tasks',
    mode: 'authenticated-ingress-to-append-only-task-journal',
    journal_path: journalPath,
    journal_events: journal.inspect().eventCount
  }));

  const shutdown = async () => {
    await started.close();
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch(error => {
  console.error(JSON.stringify({ event: 'startup_failed', error: String(error.message || error) }));
  process.exitCode = 1;
});
