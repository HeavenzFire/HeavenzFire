#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { verify } = require('../../src/core/archive-closure.js');

function main(argv) {
  const [closureFile = '-', publicKeyFile = process.env.ARCHIVE_CLOSURE_PUBLIC_KEY] = argv;
  if (!publicKeyFile) {
    process.stderr.write('archive closure and Ed25519 public key required\\n');
    return 2;
  }
  try {
    const closureText = closureFile === '-' ? fs.readFileSync(0, 'utf8') :
      fs.readFileSync(path.resolve(closureFile), 'utf8');
    const publicKey = fs.readFileSync(path.resolve(publicKeyFile), 'utf8');
    const result = verify(JSON.parse(closureText), publicKey);
    process.stdout.write(JSON.stringify(result) + '\\n');
    return result.exitCode;
  } catch (error) {
    process.stderr.write('invalid archive closure input: ' + error.message + '\\n');
    return 2;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
