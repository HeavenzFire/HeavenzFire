'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { createDotsCore } = require('./dots-core.cjs');
const { createDotsServer } = require('./dots-server.cjs');
const { createDotsPeerLinkWorker } = require('./dots-peerlink-worker.cjs');
const { createDotsInferenceLedger } = require('./dots-inference-ledger.cjs');

async function main() {
  const token = process.env.HF_DOTS_TOKEN;
  if (typeof token !== 'string' || token.length < 32) throw new Error('HF_DOTS_TOKEN must contain at least 32 characters');
  const journalPath = path.resolve(process.env.HF_DOTS_JOURNAL || path.join(__dirname, 'state', 'dots-events.jsonl'));
  const ownerPublicKeyFile = process.env.HF_DOTS_OWNER_PUBLIC_KEY_FILE;
  if (!ownerPublicKeyFile) throw new Error('HF_DOTS_OWNER_PUBLIC_KEY_FILE must point to the local owner public key PEM');
  const ownerPublicKeyPem = fs.readFileSync(path.resolve(ownerPublicKeyFile), 'utf8');
  const host = process.env.HF_DOTS_HOST || '127.0.0.1';
  const port = Number(process.env.HF_DOTS_PORT || 18799);
  const workerEnabled = process.env.HF_DOTS_PEERLINK_WORKER === 'true';
  const core = createDotsCore({ journalPath, ownerPublicKeyPem, leaseMs: workerEnabled ? 300000 : 60000 });
  const server = createDotsServer({ core, token, host, port });
  let worker = null;
  if (workerEnabled) {
    const inferenceLedgerPath = path.resolve(process.env.HF_DOTS_INFERENCE_LEDGER ||
      path.join(__dirname, 'state', 'dots-inference.jsonl'));
    const inferenceLedger = createDotsInferenceLedger({ filePath: inferenceLedgerPath });
    worker = createDotsPeerLinkWorker({
      core,
      workerId: process.env.HF_DOTS_WORKER_ID || 'dots-peerlink-local',
      peerLinkUrl: process.env.HF_PEERLINK_URL,
      peerLinkToken: process.env.HF_PEERLINK_TOKEN,
      inferenceLedger
    });
  }
  const address = await server.listen();
  process.stdout.write(JSON.stringify({ event: 'heavenzfire_dots_ready', host: address.address, port: address.port, schema_version: 1, peerlink_worker_enabled: workerEnabled }) + '\n');
  const workerAbort = new AbortController();
  const workerRun = worker ? worker.run({ signal: workerAbort.signal }).catch(error => {
    process.stderr.write(JSON.stringify({ event: 'heavenzfire_dots_worker_failed', message: String(error.message || error).slice(0, 300) }) + '\n');
  }) : Promise.resolve();
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    workerAbort.abort();
    await workerRun;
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
