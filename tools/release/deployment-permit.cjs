'use strict';
const fs = require('node:fs');
const path = require('node:path');
const permits = require('../../src/core/deployment-permit.js');
function main(argv) {
  try {
    const [command,...args] = argv;
    if (command === 'build') {
      const [requestFile,privateKeyFile,outputFile] = args;
      if (!requestFile || !privateKeyFile || !outputFile) return 2;
      const request = JSON.parse(fs.readFileSync(path.resolve(requestFile),'utf8'));
      const permit = permits.build(request,fs.readFileSync(path.resolve(privateKeyFile),'utf8'));
      fs.writeFileSync(path.resolve(outputFile),JSON.stringify(permit,null,2)+'\n',{flag:'wx',mode:0o600});
      process.stdout.write(JSON.stringify({decision:'accept',permitId:permit.permitId,expiresAt:permit.expiresAt})+'\n');
      return 0;
    }
    if (command === 'verify') {
      const [permitFile,publicKeyFile,expectationFile] = args;
      if (!permitFile || !publicKeyFile || !expectationFile) return 2;
      const record = JSON.parse(fs.readFileSync(path.resolve(permitFile),'utf8'));
      const expected = JSON.parse(fs.readFileSync(path.resolve(expectationFile),'utf8'));
      const result = permits.verify(record,{expected,publicKey:fs.readFileSync(path.resolve(publicKeyFile),'utf8'),
        ...(expected.now === undefined ? {} : {now:expected.now}),
        consumedPermitIds:expected.consumedPermitIds || []});
      process.stdout.write(JSON.stringify(result)+'\n');
      return result.exitCode;
    }
    process.stderr.write('usage: node tools/release/deployment-permit.cjs build <request.json> <private.pem> <permit.json> | verify <permit.json> <public.pem> <expectation.json>\n');
    return 2;
  } catch (e) { process.stderr.write('deployment-permit-invalid: '+(e.code || e.message)+'\n'); return 2; }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = {main};
