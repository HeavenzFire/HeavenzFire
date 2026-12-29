'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createPeerLinkHub } = require('./peerlink-hub.cjs');
const { createPeerLinkAgent } = require('./peerlink-agent.cjs');
const { PeerLinkTrustStore } = require('./peerlink-key-registry.cjs');
const { FileChainStore } = require('../QuantumLab/signed-packet-auth.cjs');

async function main() {
  const mode = process.env.HF_PEERLINK_MODE || process.argv[2] || 'hub';
  if (mode === 'hub') {
    let tls = null;
    const keyPath = process.env.HF_PEERLINK_TLS_KEY;
    const certPath = process.env.HF_PEERLINK_TLS_CERT;
    if (keyPath || certPath) {
      if (!keyPath || !certPath) throw new Error('both HF_PEERLINK_TLS_KEY and HF_PEERLINK_TLS_CERT are required');
      tls = { key: fs.readFileSync(path.resolve(keyPath)), cert: fs.readFileSync(path.resolve(certPath)) };
    }
    const requireSignedPackets = process.env.HF_PEERLINK_REQUIRE_SIGNED_PACKETS !== 'false';
    let trustStore = null, replayStore = null, packetAuth = null;
    if (requireSignedPackets) {
      const dataRoot = process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share');
      const keyRegistryPath = process.env.HF_PEERLINK_KEY_REGISTRY_PATH ||
        path.join(dataRoot, 'HeavenzFire', 'PeerLink', 'trusted-keys.json');
      const replayPath = process.env.HF_PEERLINK_REPLAY_STORE_PATH ||
        path.join(dataRoot, 'HeavenzFire', 'PeerLink', 'replay-chain.jsonl');
      trustStore = new PeerLinkTrustStore({ filePath: keyRegistryPath });
      replayStore = new FileChainStore({ filePath: replayPath });
      packetAuth = {
        keyring: () => trustStore.keyring(), store: replayStore,
        senderId: process.env.HF_PEERLINK_SENDER_ID || 'unified-field-orchestrator',
        chainId: process.env.HF_PEERLINK_CHAIN_ID || 'heavenzfire-peerlink-controller'
      };
    }
    let hub;
    try { hub = createPeerLinkHub({ tls, packetAuth, requireSignedPackets }); }
    catch (error) { if (replayStore) replayStore.close(); throw error; }
    let address;
    try { address = await hub.listen(); }
    catch (error) {
      try { await hub.close(); } catch { /* server may never have reached listening state */ }
      if (replayStore) replayStore.close();
      throw error;
    }
    process.stdout.write(JSON.stringify({
      event: 'peerlink_hub_ready', host: address.address, port: address.port,
      protocol_version: 1, signed_packets: requireSignedPackets ? 'required' : 'disabled',
      journal: process.env.HF_PEERLINK_JOURNAL || 'state/peerlink-events.jsonl'
    }) + '\n');
    const stop = async () => {
      await hub.close();
      if (replayStore) replayStore.close();
      process.exitCode = 0;
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    return;
  }
  if (mode === 'agent') {
    const agent = createPeerLinkAgent();
    const session = await agent.connect();
    process.stdout.write(JSON.stringify({ event: 'peerlink_agent_connected', ...session }) + '\n');
    await agent.run();
    return;
  }
  throw new Error('mode must be hub or agent');
}

if (require.main === module) {
  main().catch(error => {
    process.stderr.write(JSON.stringify({ event: 'peerlink_start_failed', code: error.code || 'startup_error', message: error.message }) + '\n');
    process.exitCode = 1;
  });
}

module.exports = { main };
