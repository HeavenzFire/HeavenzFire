'use strict';

// One-process Windows development bridge: PeerLink hub, inference worker and orchestrator.
// All listeners are loopback-only. No shell or filesystem task capability is exposed.

const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createPeerLinkHub } = require('./peerlink-hub.cjs');
const { createPeerLinkAgent } = require('./peerlink-agent.cjs');
const { createOrchestrator } = require('../LocalOrchestrator/orchestrator.cjs');

function loopbackHost(value, label) {
  const host = value || '127.0.0.1';
  if (!['127.0.0.1', '::1', 'localhost'].includes(host)) throw new Error(label + '_must_bind_loopback');
  return host;
}

function closeServer(server) {
  return new Promise((resolve, reject) => {
    if (!server || !server.listening) return resolve();
    server.close(error => error ? reject(error) : resolve());
  });
}

async function main() {
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (nodeMajor < 18) throw new Error('node_18_or_later_required');

  const token = process.env.HF_PEERLINK_TOKEN || crypto.randomBytes(32).toString('hex');
  if (token.length < 32) throw new Error('HF_PEERLINK_TOKEN_must_be_at_least_32_characters');

  const peerHost = loopbackHost(process.env.HF_PEERLINK_HOST, 'peerlink_host');
  const orchestratorHost = loopbackHost(process.env.HF_ORCHESTRATOR_HOST, 'orchestrator_host');
  const peerPort = Number(process.env.HF_PEERLINK_PORT || 18990);
  const orchestratorPort = Number(process.env.HF_ORCHESTRATOR_PORT || 18797);
  if (!Number.isInteger(peerPort) || peerPort < 1 || peerPort > 65535) throw new Error('invalid_peerlink_port');
  if (!Number.isInteger(orchestratorPort) || orchestratorPort < 1 || orchestratorPort > 65535) throw new Error('invalid_orchestrator_port');
  if (peerPort === orchestratorPort) throw new Error('service_ports_must_be_different');

  const model = process.env.HF_PEERLINK_MODEL || process.env.HF_LOCAL_MODEL || 'heavenzfire-runtime:latest';
  const inferenceUrl = process.env.HF_PEERLINK_INFERENCE_URL || 'http://127.0.0.1:11434';
  const peerId = process.env.HF_PEERLINK_PEER_ID ||
    ('windows-' + os.hostname().replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 48));

  process.env.HF_PEERLINK_TOKEN = token;
  process.env.HF_PEERLINK_MODEL = model;
  process.env.HF_ORCHESTRATOR_PROVIDER = 'peerlink';
  process.env.HF_ORCHESTRATOR_HOST = orchestratorHost;
  process.env.HF_ORCHESTRATOR_PORT = String(orchestratorPort);

  const journalPath = process.env.HF_PEERLINK_JOURNAL ||
    path.join(__dirname, 'state', 'peerlink-events.jsonl');
  const hub = createPeerLinkHub({ token, host: peerHost, port: peerPort, journalPath });

  let orchestrator;
  let agent;
  let orchestratorListening = false;

  try {
    const peerAddress = await hub.listen();
    const peerLinkUrl = 'http://' + (peerAddress.address.includes(':') ? '[' + peerAddress.address + ']' : peerAddress.address) + ':' + peerAddress.port;

    agent = createPeerLinkAgent({ hubUrl: peerLinkUrl + '/', token, peerId, inferenceUrl, model });
    const registration = await agent.connect();

    orchestrator = createOrchestrator({
      host: orchestratorHost, port: orchestratorPort, provider: 'peerlink',
      model, peerLinkUrl, peerLinkToken: token
    });

    await new Promise((resolve, reject) => {
      const onError = error => { orchestrator.server.off('listening', onListening); reject(error); };
      const onListening = () => { orchestrator.server.off('error', onError); orchestratorListening = true; resolve(); };
      orchestrator.server.once('error', onError);
      orchestrator.server.once('listening', onListening);
      orchestrator.server.listen(orchestratorPort, orchestratorHost);
    });

    process.stdout.write(JSON.stringify({
      event: 'heavenzfire_bridge_ready',
      services: {
        peerlink: { host: peerHost, port: peerPort, url: peerLinkUrl },
        orchestrator: { host: orchestratorHost, port: orchestratorPort, url: 'http://' + orchestratorHost + ':' + orchestratorPort }
      },
      worker: { peer_id: registration.peer_id, capabilities: registration.capabilities, inference_url: inferenceUrl, model },
      security: { listeners: 'loopback-only', token: 'DPAPI-current-user-persisted-by-launcher', task_capability: 'inference.chat-only', shell_access: false, filesystem_access: false },
      journal: journalPath
    }) + '\n');

    const workerLoop = agent.run().catch(error => {
      process.stderr.write(JSON.stringify({ event: 'peerlink_worker_loop_failed', message: String(error.message || error) }) + '\n');
      process.exitCode = 1;
    });

    let stopping = false;
    const stop = async signal => {
      if (stopping) return;
      stopping = true;
      process.stdout.write(JSON.stringify({ event: 'heavenzfire_bridge_stopping', signal }) + '\n');
      agent.stop();
      try {
        await closeServer(orchestrator.server);
        await hub.close();
      } catch (error) {
        process.stderr.write(JSON.stringify({ event: 'heavenzfire_bridge_shutdown_error', message: String(error.message || error) }) + '\n');
        process.exitCode = 1;
      }
    };
    process.once('SIGINT', () => { void stop('SIGINT'); });
    process.once('SIGTERM', () => { void stop('SIGTERM'); });
    await workerLoop;
    if (!stopping) await stop('worker_loop_ended');
  } catch (error) {
    if (orchestratorListening) await closeServer(orchestrator.server).catch(() => {});
    await hub.close().catch(() => {});
    throw error;
  }
}

if (require.main === module) {
  main().catch(error => {
    process.stderr.write(JSON.stringify({ event: 'heavenzfire_bridge_start_failed', code: error.code || 'startup_error', message: String(error.message || error) }) + '\n');
    process.exitCode = 1;
  });
}

module.exports = { main, loopbackHost };
