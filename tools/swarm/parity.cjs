#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { verify } = require('../../src/core/capability-parity.js');

function main(argv) {
  const [registryFile = '-', publicKeyFile = process.env.PARITY_REGISTRY_PUBLIC_KEY] = argv;
  if (!publicKeyFile) {
    process.stderr.write('parity registry and Ed25519 public key required\n');
    return 2;
  }
  try {
    const registryText = registryFile === '-' ? fs.readFileSync(0, 'utf8') :
      fs.readFileSync(path.resolve(registryFile), 'utf8');
    const publicKey = fs.readFileSync(path.resolve(publicKeyFile), 'utf8');
    const result = verify(JSON.parse(registryText), publicKey);
    process.stdout.write(JSON.stringify(result) + '\n');
    return result.exitCode;
  } catch (error) {
    process.stderr.write('invalid parity registry input: ' + error.message + '\n');
    return 2;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
