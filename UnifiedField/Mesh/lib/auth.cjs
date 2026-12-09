'use strict';

const crypto = require('node:crypto');
const { verify } = require('./identity.cjs');

function requestPayload({ nodeId, method, path, timestamp, nonce, body }) {
  const bodyHash = crypto.createHash('sha256').update(body || '').digest('hex');
  return { nodeId, method: method.toUpperCase(), path, timestamp, nonce, bodyHash };
}

function createReplayGuard({ windowMs = 60_000, maxEntries = 20_000, now = Date.now } = {}) {
  const seen = new Map();
  return {
    accept(nodeId, nonce, timestamp) {
      const current = now();
      if (!Number.isFinite(timestamp) || Math.abs(current - timestamp) > windowMs) return false;
      if (typeof nonce !== 'string' || !/^[a-zA-Z0-9_-]{16,128}$/.test(nonce)) return false;
      for (const [key, expiry] of seen) if (expiry <= current) seen.delete(key);
      const key = nodeId + ':' + nonce;
      if (seen.has(key) || seen.size >= maxEntries) return false;
      seen.set(key, current + windowMs);
      return true;
    }
  };
}

function verifyNodeRequest(registry, replayGuard, request) {
  const node = registry.get(request.nodeId);
  if (!node || node.status !== 'active') return { ok: false, reason: 'node-not-active' };
  const payload = requestPayload(request);
  if (!verify(node.publicKey, payload, request.signature)) return { ok: false, reason: 'invalid-signature' };
  if (!replayGuard.accept(request.nodeId, request.nonce, request.timestamp)) return { ok: false, reason: 'stale-or-replayed-request' };
  return { ok: true, node };
}

module.exports = { requestPayload, createReplayGuard, verifyNodeRequest };
