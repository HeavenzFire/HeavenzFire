'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { canonical } = require('./verify-receipt.cjs');
function main(argv) {
  if (argv.length < 1 || argv.length > 2 || !process.env.LOCAL_PRIVATE_KEY) {
    process.stderr.write('Usage: LOCAL_PRIVATE_KEY=<Ed25519 PEM> node generate-receipt.cjs <receipt-payload.json> [receipt.json]\n');
    return 2;
  }
  try {
    const payload = JSON.parse(fs.readFileSync(argv[0], 'utf8'));
    if (!payload.envelope || !payload.environment || !Array.isArray(payload.testGroups)) throw new Error('Payload must include envelope, environment, and testGroups');
    const privateKey = crypto.createPrivateKey(process.env.LOCAL_PRIVATE_KEY);
    if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('LOCAL_PRIVATE_KEY must be an Ed25519 private key');
    const signature = crypto.sign(null, Buffer.from(canonical(payload)), privateKey).toString('base64');
    const output = argv[1] || 'artifacts/green-receipt/receipt.json';
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify({ algorithm: 'Ed25519', payload, signature }, null, 2) + '\n', { mode: 0o600 });
    process.stdout.write(JSON.stringify({ output, algorithm: 'Ed25519' }) + '\n');
    return 0;
  } catch (error) { process.stderr.write(String(error.message || error) + '\n'); return 1; }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
