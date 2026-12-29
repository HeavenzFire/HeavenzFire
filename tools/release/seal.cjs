#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { verify: verifyBundleSeal } = require('../../src/core/bundle-seal.js');
const { verify: verifyHandoffSeal } = require('../../src/core/handoff-seal.js');

function readInput(file) {
  return file && file !== '-' ? fs.readFileSync(path.resolve(file), 'utf8') : fs.readFileSync(0, 'utf8');
}

function main(argv) {
  const [inputFile = '-'] = argv;
  let seal;
  try {
    seal = JSON.parse(readInput(inputFile));
  } catch (error) {
    process.stderr.write('invalid input: ' + error.message + '\n');
    return 2;
  }
  const handoff = !!seal && typeof seal === 'object' &&
    (Object.prototype.hasOwnProperty.call(seal, 'manifestHash') ||
     Object.prototype.hasOwnProperty.call(seal, 'recipientHash'));
  const publicKeyFile = argv[1] ||
    process.env[handoff ? 'HANDOFF_SEAL_PUBLIC_KEY' : 'BUNDLE_SEAL_PUBLIC_KEY'];
  if (!publicKeyFile) {
    process.stderr.write('public key required (argument or matching seal public-key environment variable)\n');
    return 2;
  }
  let publicKey;
  try {
    publicKey = fs.readFileSync(path.resolve(publicKeyFile), 'utf8');
  } catch (error) {
    process.stderr.write('invalid input: ' + error.message + '\n');
    return 2;
  }
  const result = (handoff ? verifyHandoffSeal : verifyBundleSeal)(seal, { publicKey });
  process.stdout.write(JSON.stringify(result) + '\n');
  return result.exitCode;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
