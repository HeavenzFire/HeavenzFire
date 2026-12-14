'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function main(argv = process.argv.slice(2)) {
  const [keyId, privatePathArg, publicPathArg] = argv;
  const passphrase = process.env.HF_PEERLINK_MLDSA_PASSPHRASE;
  if (!keyId || !/^[A-Za-z0-9._-]{1,96}$/.test(keyId) || !privatePathArg || !publicPathArg) {
    throw new Error('usage: node peerlink-pqc-keygen.cjs <key-id> <encrypted-private.pem> <public.pem>');
  }
  if (typeof passphrase !== 'string' || passphrase.length < 16) {
    throw new Error('HF_PEERLINK_MLDSA_PASSPHRASE must be loaded from a local secret store and contain at least 16 characters');
  }
  const privatePath = path.resolve(privatePathArg);
  const publicPath = path.resolve(publicPathArg);
  if (privatePath === publicPath || fs.existsSync(privatePath) || fs.existsSync(publicPath)) {
    throw new Error('refusing to overwrite an existing key file');
  }
  const pair = crypto.generateKeyPairSync('ml-dsa-65', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: {
      type: 'pkcs8',
      format: 'pem',
      cipher: 'aes-256-cbc',
      passphrase
    }
  });
  fs.mkdirSync(path.dirname(privatePath), { recursive: true });
  fs.mkdirSync(path.dirname(publicPath), { recursive: true });
  fs.writeFileSync(privatePath, pair.privateKey, { flag: 'wx', mode: 0o600 });
  try {
    fs.writeFileSync(publicPath, pair.publicKey, { flag: 'wx', mode: 0o644 });
  } catch (error) {
    fs.rmSync(privatePath, { force: true });
    throw error;
  }
  process.stdout.write(JSON.stringify({
    algorithm: 'ML-DSA-65',
    key_id: keyId,
    private_key_path: privatePath,
    public_key_path: publicPath,
    private_key_encrypted: true
  }) + '\n');
}

if (require.main === module) {
  try { main(); }
  catch (error) {
    process.stderr.write((error.message || 'key generation failed') + '\n');
    process.exitCode = 1;
  }
}

module.exports = { main };
