'use strict';

const crypto = require('node:crypto');

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function createIdentity(nodeId) {
  if (typeof nodeId !== 'string' || !/^[a-zA-Z0-9._-]{1,96}$/.test(nodeId)) {
    throw new TypeError('nodeId must be 1-96 safe identifier characters');
  }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    nodeId,
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  };
}

function sign(identity, payload) {
  const key = crypto.createPrivateKey(identity.privateKey);
  return crypto.sign(null, Buffer.from(canonical(payload)), key).toString('base64url');
}

function verify(publicKeyPem, payload, signature) {
  try {
    return crypto.verify(null, Buffer.from(canonical(payload)), crypto.createPublicKey(publicKeyPem), Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
}

module.exports = { canonical, createIdentity, sign, verify };
