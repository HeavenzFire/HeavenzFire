#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { verify } = require('../../src/core/proof-envelope.js');

function main(argv) {
  const [envelopeFile = '-', publicKeyFile = process.env.PROOF_ENVELOPE_PUBLIC_KEY] = argv;
  if (!publicKeyFile) {
    process.stderr.write('proof envelope and Ed25519 public key required\\n');
    return 2;
  }
  try {
    const envelopeText = envelopeFile === '-' ? fs.readFileSync(0, 'utf8') :
      fs.readFileSync(path.resolve(envelopeFile), 'utf8');
    const publicKey = fs.readFileSync(path.resolve(publicKeyFile), 'utf8');
    const result = verify(JSON.parse(envelopeText), publicKey);
    process.stdout.write(JSON.stringify(result) + '\\n');
    return result.exitCode;
  } catch (error) {
    process.stderr.write('invalid proof envelope input: ' + error.message + '\\n');
    return 2;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
