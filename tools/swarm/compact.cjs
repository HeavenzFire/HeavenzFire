#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { build, verify } = require('../../src/core/cold-storage.js');

function main(argv) {
  const [inputFile = '-', privateKeyFile = process.env.COLD_STORAGE_PRIVATE_KEY,
    publicKeyFile = process.env.COLD_STORAGE_PUBLIC_KEY,
    auditPublicKeyFile = process.env.COLD_STORAGE_AUDIT_PUBLIC_KEY || publicKeyFile] = argv;
  if (!privateKeyFile || !publicKeyFile) {
    process.stderr.write('private and public keys required (arguments or COLD_STORAGE_*_KEY)\n');
    return 2;
  }
  try {
    const raw = inputFile === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(inputFile), 'utf8');
    const input = JSON.parse(raw);
    const privateKey = fs.readFileSync(path.resolve(privateKeyFile), 'utf8');
    const publicKey = fs.readFileSync(path.resolve(publicKeyFile), 'utf8');
    const auditPublicKey = fs.readFileSync(path.resolve(auditPublicKeyFile), 'utf8');
    const index = build(input, privateKey, { auditPublicKey });
    const outcome = verify(index, { audit: input.audit, publicKey, auditPublicKey });
    process.stdout.write(JSON.stringify({ ...outcome, index }) + '\n');
    return outcome.exitCode;
  } catch (error) {
    process.stderr.write('invalid cold-storage input: ' + error.message + '\n');
    return 2;
  }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
