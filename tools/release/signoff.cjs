#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { evaluate } = require('../../src/core/signoff-packet.js');

function readInput(file) {
  if (file && file !== '-') return fs.readFileSync(path.resolve(file), 'utf8');
  return fs.readFileSync(0, 'utf8');
}

function main(argv) {
  const [inputFile = '-', publicKeyFile = process.env.SIGNOFF_PUBLIC_KEY] = argv;
  if (!publicKeyFile) {
    process.stderr.write('public key required (argument or SIGNOFF_PUBLIC_KEY)\n');
    return 2;
  }

  let packet;
  let publicKey;
  try {
    packet = JSON.parse(readInput(inputFile));
    publicKey = fs.readFileSync(path.resolve(publicKeyFile), 'utf8');
  } catch (error) {
    process.stderr.write('invalid input: ' + error.message + '\n');
    return 2;
  }

  const outcome = evaluate(packet, { publicKey });
  process.stdout.write(JSON.stringify(outcome) + '\n');
  return outcome.exitCode;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { main };
