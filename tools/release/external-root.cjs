'use strict';
const fs = require('node:fs');
const path = require('node:path');
const custody = require('../../src/core/external-root-custody.js');
function read(file) { return JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')); }
function write(file, value) { fs.writeFileSync(path.resolve(file), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' }); }
function main(argv) {
  const [command, ...args] = argv;
  try {
    if (command === 'build') {
      const [packetFile, rootFile, privateKeyFile, publicKeysFile, outputFile] = args;
      if (!outputFile) return 2;
      const record = custody.build(read(packetFile), read(rootFile), fs.readFileSync(path.resolve(privateKeyFile), 'utf8'), { publicKeys: read(publicKeysFile) });
      write(outputFile, record);
      process.stdout.write(JSON.stringify({ decision: record.decision, custodyId: record.custodyId }) + '\n');
      return record.decision === 'accept' ? 0 : 1;
    }
    if (command === 'verify') {
      const [recordFile, packetFile, rootFile, publicKeyFile, publicKeysFile] = args;
      if (!publicKeysFile) return 2;
      const result = custody.verify(read(recordFile), read(packetFile), read(rootFile), {
        publicKey: fs.readFileSync(path.resolve(publicKeyFile), 'utf8'), publicKeys: read(publicKeysFile)
      });
      process.stdout.write(JSON.stringify(result) + '\n');
      return result.exitCode;
    }
    process.stderr.write('usage: node tools/release/external-root.cjs build <packet.json> <trusted-root.json> <private.pem> <public-keys.json> <custody.json> | verify <custody.json> <packet.json> <trusted-root.json> <public.pem> <public-keys.json>\n');
    return 2;
  } catch (error) {
    process.stderr.write('external-root-custody-invalid: ' + error.message + '\n');
    return 2;
  }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
