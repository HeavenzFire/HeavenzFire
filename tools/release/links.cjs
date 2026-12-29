#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { verify } = require('../../src/core/artifact-links.js');
function readJson(file) { return JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')); }
function main(argv) {
  const [packetFile, keysFile] = argv;
  if (!packetFile || !keysFile) {
    process.stderr.write('usage: node tools/release/links.cjs <evidence-set.json> <public-keys.json>\n');
    return 2;
  }
  let packet, publicKeys;
  try { packet = readJson(packetFile); publicKeys = readJson(keysFile); }
  catch (error) { process.stderr.write('invalid input: ' + error.message + '\n'); return 2; }
  const result = verify(packet, { publicKeys });
  process.stdout.write(JSON.stringify(result) + '\n');
  return result.exitCode;
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
