'use strict';
const { createPeerLinkHub } = require('../../UnifiedField/PeerLink/peerlink-hub.cjs');
const hub = createPeerLinkHub({
  host: process.env.HF_PEERLINK_HOST || '127.0.0.1',
  port: Number(process.env.HF_PEERLINK_PORT || 18990),
  journalPath: process.env.HF_PEERLINK_JOURNAL
});
hub.listen().then(address => {
  process.stdout.write(JSON.stringify({ event: 'peerlink_listening', address }) + '\n');
}).catch(error => {
  process.stderr.write(JSON.stringify({ event: 'peerlink_start_failed', code: error.code || 'startup_error' }) + '\n');
  process.exitCode = 1;
});
const shutdown = () => hub.close().finally(() => process.exit(0));
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);