'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createDotsCore } = require('./dots-core.cjs');
const { createDotsServer } = require('./dots-server.cjs');

async function main() {
  const token = process.env.HF_DOTS_TOKEN;
  const publicKeyFile = process.env.HF_DOTS_OWNER_PUBLIC_KEY_FILE;
  if (typeof token !== 'string' || token.length < 32) throw new Error('HF_DOTS_TOKEN must contain at least 32 characters');
  if (!publicKeyFile) throw new Error('HF_DOTS_OWNER_PUBLIC_KEY_FILE is required');
  const host = process.env.HF_DOTS_HOST || '127.0.0.1';
  if (host !== '127.0.0.1' && host !== '::1' && host !== 'localhost') throw new Error('Dots browser-console server is loopback-only');
  const port = Number(process.env.HF_DOTS_PORT || 18799);
  const stateRoot = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'HeavenzFire', 'Dots') : path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'), 'heavenzfire');
  const journalPath = path.resolve(process.env.HF_DOTS_JOURNAL || path.join(stateRoot, 'dots-browser-console-events.jsonl'));
  const publicKeyPem = fs.readFileSync(path.resolve(publicKeyFile), 'utf8');
  const core = createDotsCore({ journalPath, ownerPublicKeyPem: publicKeyPem, leaseMs: 120000 });
  const server = createDotsServer({ core, token, host, port });
  const address = await server.listen();
  process.stdout.write(JSON.stringify({ event: 'dots_browser_console_ready', host: address.address, port: address.port, journal: journalPath, worker: 'browser-console-extension' }) + '\n');
  let stopping = false;
  const stop = async () => { if (stopping) return; stopping = true; await server.close(); core.close(); };
  process.once('SIGINT', () => stop().catch(() => { process.exitCode = 1; }));
  process.once('SIGTERM', () => stop().catch(() => { process.exitCode = 1; }));
}
if (require.main === module) main().catch(error => { process.stderr.write(JSON.stringify({ error: String(error.message || error).slice(0, 240) }) + '\n'); process.exitCode = 1; });
module.exports = { main };
