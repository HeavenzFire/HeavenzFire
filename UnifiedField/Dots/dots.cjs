'use strict';

const path = require('node:path');
const { createDotsCore } = require('./dots-core.cjs');
const { createDotsServer } = require('./dots-server.cjs');

async function main() {
  const token = process.env.HF_DOTS_TOKEN;
  if (typeof token !== 'string' || token.length < 32) throw new Error('HF_DOTS_TOKEN must contain at least 32 characters');
  const journalPath = path.resolve(process.env.HF_DOTS_JOURNAL || path.join(__dirname, 'state', 'dots-events.jsonl'));
  const host = process.env.HF_DOTS_HOST || '127.0.0.1';
  const port = Number(process.env.HF_DOTS_PORT || 18799);
  const core = createDotsCore({ journalPath });
  const server = createDotsServer({ core, token, host, port });
  const address = await server.listen();
  process.stdout.write(JSON.stringify({ event: 'heavenzfire_dots_ready', host: address.address, port: address.port, schema_version: 1 }) + '\n');
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await server.close();
    core.close();
  };
  process.once('SIGINT', () => stop().catch(() => { process.exitCode = 1; }));
  process.once('SIGTERM', () => stop().catch(() => { process.exitCode = 1; }));
}

if (require.main === module) {
  main().catch(error => {
    process.stderr.write(JSON.stringify({ event: 'heavenzfire_dots_start_failed', message: String(error.message || error).slice(0, 300) }) + '\n');
    process.exitCode = 1;
  });
}

module.exports = { main };
