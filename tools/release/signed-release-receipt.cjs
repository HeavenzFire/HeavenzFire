'use strict';
const fs = require('node:fs');
const path = require('node:path');
const receipt = require('../../src/core/signed-release-receipt.js');
function read(file) { return JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')); }
function main(argv) {
  try {
    const [command, ...args] = argv;
    if (command === 'build') {
      const [metadataFile, releaseSetFile, ledgerFile, privateKeyFile, outputFile] = args;
      if (!outputFile) return 2;
      const result = receipt.build(read(metadataFile), read(releaseSetFile), read(ledgerFile),
        fs.readFileSync(path.resolve(privateKeyFile), 'utf8'));
      fs.writeFileSync(path.resolve(outputFile), JSON.stringify(result, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      process.stdout.write(JSON.stringify({ decision: 'accept', releaseId: result.payload.releaseId,
        signerKeyId: result.payload.signerKeyId }) + '\n');
      return 0;
    }
    if (command === 'verify') {
      const [receiptFile, publicKeyFile, metadataFile, releaseSetFile, ledgerFile] = args;
      if (!ledgerFile) return 2;
      const result = receipt.verify(read(receiptFile), {
        publicKey: fs.readFileSync(path.resolve(publicKeyFile), 'utf8'),
        ...read(metadataFile), releaseSet: read(releaseSetFile), consumptionLedger: read(ledgerFile)
      });
      process.stdout.write(JSON.stringify(result) + '\n');
      return result.exitCode;
    }
    process.stderr.write('usage: node tools/release/signed-release-receipt.cjs build <metadata.json> <release-set.json> <consumption-ledger.json> <private.pem> <receipt.json> | verify <receipt.json> <public.pem> <metadata.json> <release-set.json> <consumption-ledger.json>\n');
    return 2;
  } catch (error) {
    process.stderr.write('signed-release-receipt-invalid: ' + (error.code || error.message) + '\n');
    return 2;
  }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
