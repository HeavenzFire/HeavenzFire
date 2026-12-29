#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { evaluate } = require('../../src/core/readiness-probe.js');

function readInput(file) {
  if (file && file !== '-') return fs.readFileSync(path.resolve(file), 'utf8');
  return fs.readFileSync(0, 'utf8');
}

function main(argv) {
  const [inputFile = '-', publicKeyFile = process.env.READINESS_PROBE_PUBLIC_KEY] = argv;
  if (!publicKeyFile) {
    process.stderr.write('public key required (argument or READINESS_PROBE_PUBLIC_KEY)\n');
    return 2;
  }

  let probe;
  let publicKey;
  try {
    probe = JSON.parse(readInput(inputFile));
    publicKey = fs.readFileSync(path.resolve(publicKeyFile), 'utf8');
  } catch (error) {
    process.stderr.write('invalid input: ' + error.message + '\n');
    return 2;
  }

  const outcome = evaluate(probe, { publicKey });
  process.stdout.write(JSON.stringify(outcome) + '\n');
  return outcome.exitCode;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { main };
