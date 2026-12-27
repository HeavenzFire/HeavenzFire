'use strict';

const path = require('node:path');
const { createWindowsDpapiProvider } = require('./windows-dpapi-provider.cjs');
const { PeerLinkKeyRegistry } = require('./peerlink-key-registry.cjs');

async function main(argv = process.argv.slice(2)) {
  if (process.platform !== 'win32') throw new Error('peerlink_key_admin_requires_windows_dpapi');
  const command = argv[0];
  const dataRoot = process.env.LOCALAPPDATA || process.cwd();
  const filePath = process.env.HF_PEERLINK_KEY_REGISTRY_PATH ||
    path.join(dataRoot, 'HeavenzFire', 'PeerLink', 'trusted-keys.json');
  const senderId = process.env.HF_PEERLINK_SENDER_ID || 'unified-field-orchestrator';
  const chainId = process.env.HF_PEERLINK_CHAIN_ID || 'heavenzfire-peerlink-controller';
  const registry = new PeerLinkKeyRegistry({ filePath, custodyProvider: createWindowsDpapiProvider() });
  try {
    if (command === 'list') {
      process.stdout.write(JSON.stringify(registry.records.map(record => ({
        senderId: record.senderId, chainId: record.chainId, epoch: record.epoch,
        keyId: record.keyId, revoked: record.revoked, createdAt: record.createdAt,
        revokedAt: record.revokedAt || null
      }))) + '\n');
      return;
    }
    if (command === 'rotate') {
      const key = await registry.rotate({ senderId, chainId });
      process.stdout.write(JSON.stringify({ rotated: true, senderId, chainId, epoch: key.epoch, keyId: key.keyId }) + '\n');
      return;
    }
    if (command === 'revoke') {
      const keyId = argv[1];
      if (!keyId) throw new Error('usage: node peerlink-key-admin.cjs revoke <keyId>');
      const revoked = await registry.revoke({ senderId, keyId });
      if (!revoked) throw new Error('peerlink_key_not_found');
      process.stdout.write(JSON.stringify({ revoked: true, senderId, keyId }) + '\n');
      return;
    }
    throw new Error('usage: node peerlink-key-admin.cjs list|rotate|revoke <keyId>');
  } finally { registry.close(); }
}

if (require.main === module) {
  main().catch(error => {
    process.stderr.write(JSON.stringify({ error: error.code || 'key_admin_failed', message: error.message }) + '\n');
    process.exitCode = 1;
  });
}
module.exports = { main };
