'use strict';

const crypto = require('node:crypto');

function registrationPayload({ protocol_version, peer_id, client_nonce, capabilities }) {
  if (protocol_version !== 1 || typeof peer_id !== 'string' ||
      typeof client_nonce !== 'string' || !Array.isArray(capabilities)) {
    throw new TypeError('invalid PeerLink PQ identity transcript');
  }
  const canonical = {
    domain: 'HF-PEERLINK-REGISTER-v1',
    protocol_version,
    peer_id,
    client_nonce,
    capabilities: [...capabilities].sort()
  };
  return Buffer.from(JSON.stringify(canonical), 'utf8');
}

function verifyRegistrationProof({ peer_id, protocol_version, client_nonce, capabilities, key_id, signature }, trustedRecord) {
  try {
    if (!trustedRecord || typeof trustedRecord !== 'object' ||
        trustedRecord.key_id !== key_id ||
        typeof trustedRecord.public_key_pem !== 'string' ||
        typeof signature !== 'string' || !/^[A-Za-z0-9_-]+$/.test(signature)) return false;
    const publicKey = crypto.createPublicKey(trustedRecord.public_key_pem);
    if (publicKey.asymmetricKeyType !== 'ml-dsa-65') return false;
    const bytes = Buffer.from(signature, 'base64url');
    if (!bytes.length) return false;
    return crypto.verify(
      null,
      registrationPayload({ protocol_version, peer_id, client_nonce, capabilities }),
      publicKey,
      bytes
    );
  } catch {
    return false;
  }
}

module.exports = { registrationPayload, verifyRegistrationProof };
