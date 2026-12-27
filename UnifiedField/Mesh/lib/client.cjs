'use strict';

const crypto = require('node:crypto');
const { requestPayload } = require('./auth.cjs');
const { sign } = require('./identity.cjs');

function createSignedHeaders(identity, { method, path, body = '', now = Date.now, nonce = () => crypto.randomBytes(18).toString('base64url') }) {
  const timestamp = now();
  const request = requestPayload({ nodeId: identity.nodeId, method, path, timestamp, nonce: nonce(), body });
  return {
    'x-hf-node-id': identity.nodeId,
    'x-hf-timestamp': String(timestamp),
    'x-hf-nonce': request.nonce,
    'x-hf-signature': sign(identity, request)
  };
}

module.exports = { createSignedHeaders };
