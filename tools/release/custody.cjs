#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { verify } = require('../../src/core/custody-ledger.js');
function readInput(file) {
  return file && file !== '-' ? fs.readFileSync(path.resolve(file), 'utf8') : fs.readFileSync(0, 'utf8');
}
function main(argv) {
  const [inputFile = '-', publicKeyFile = process.env.CUSTODY_LEDGER_PUBLIC_KEY] = argv;
  if (!publicKeyFile) {
    process.stderr.write('public key required (argument or CUSTODY_LEDGER_PUBLIC_KEY)\n');
    return 2;
  }
  let ledger, publicKey;
  try {
    ledger = JSON.parse(readInput(inputFile));
    publicKey = fs.readFileSync(path.resolve(publicKeyFile), 'utf8');
  } catch (error) {
    process.stderr.write('invalid input: ' + error.message + '\n');
    return 2;
  }
  const result = verify(ledger, { publicKey });
  process.stdout.write(JSON.stringify(result) + '\n');
  return result.exitCode;
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
