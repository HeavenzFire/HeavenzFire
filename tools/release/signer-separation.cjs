'use strict';
const fs = require('node:fs');
const path = require('node:path');
const verifier = require('../../src/core/signer-separation.js');
function read(file) { return JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')); }
function main(argv) {
  const [command, ...args] = argv;
  try {
    if (command === 'build') {
      const [packet, keys, privateKey, output, timestamp] = args;
      if (!output) return 2;
      const record = verifier.build({ packet: read(packet), publicKeys: read(keys), ...(timestamp ? { timestamp } : {}) }, fs.readFileSync(path.resolve(privateKey), 'utf8'));
      fs.writeFileSync(path.resolve(output), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
      process.stdout.write(JSON.stringify({ decision: record.decision, attestationId: record.attestationId }) + '\n');
      return record.decision === 'release' ? 0 : 1;
    }
    if (command === 'verify') {
      const [record, packet, keys, attestorPublicKey] = args;
      if (!attestorPublicKey) return 2;
      const result = verifier.verify(read(record), {
        packet: read(packet), publicKeys: read(keys),
        attestorPublicKey: fs.readFileSync(path.resolve(attestorPublicKey), 'utf8')
      });
      process.stdout.write(JSON.stringify(result) + '\n');
      return result.exitCode;
    }
    process.stderr.write('usage: node tools/release/signer-separation.cjs build <packet.json> <artifact-public-keys.json> <attestor-private.pem> <record.json> [iso-timestamp] | verify <record.json> <packet.json> <artifact-public-keys.json> <attestor-public.pem>\n');
    return 2;
  } catch (error) {
    process.stderr.write('signer-separation-invalid: ' + error.message + '\n');
    return 2;
  }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
