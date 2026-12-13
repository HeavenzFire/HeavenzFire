'use strict';

const path = require('node:path');
const {
  createFileIdempotencyStore,
  startN8nWebhookServer
} = require('./n8n-webhook-adapter.cjs');

async function main() {
  const token = process.env.HEAVENZFIRE_N8N_WEBHOOK_TOKEN;
  const stateDir = process.env.HEAVENZFIRE_N8N_STATE_DIR;
  if (!token || token.length < 32) throw new Error('HEAVENZFIRE_N8N_WEBHOOK_TOKEN must contain at least 32 characters');
  if (!stateDir) throw new Error('HEAVENZFIRE_N8N_STATE_DIR must be explicitly configured');

  // This entrypoint is deliberately ingress-only until a canonical task
  // dispatcher is wired. It authenticates and validates, then fails closed.
  const store = createFileIdempotencyStore(path.resolve(stateDir));
  const started = await startN8nWebhookServer({
    token,
    idempotencyStore: store,
    onTask: async () => { throw new Error('task_dispatcher_not_configured'); }
  });
  console.log(JSON.stringify({
    event: 'listening',
    service: 'heavenzfire-n8n-webhook',
    host: started.address.address,
    port: started.address.port,
    route: '/webhook/heavenzfire/tasks',
    mode: 'ingress-only-dispatch-disabled'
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
