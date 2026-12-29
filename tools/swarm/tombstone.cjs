#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { evaluate } = require('../../src/core/tombstone.js');

function main(argv) {
  const [recordFile = '-', publicKeyFile = process.env.TOMBSTONE_PUBLIC_KEY] = argv;
  if (!publicKeyFile) {
    process.stderr.write('tombstone record and Ed25519 public key required\n');
    return 2;
  }
  try {
    const recordText = recordFile === '-' ? fs.readFileSync(0, 'utf8') :
      fs.readFileSync(path.resolve(recordFile), 'utf8');
    const publicKey = fs.readFileSync(path.resolve(publicKeyFile), 'utf8');
    const result = evaluate(JSON.parse(recordText), { publicKey });
    process.stdout.write(JSON.stringify(result) + '\n');
    return result.exitCode;
  } catch (error) {
    process.stderr.write('invalid tombstone input: ' + error.message + '\n');
    return 2;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
