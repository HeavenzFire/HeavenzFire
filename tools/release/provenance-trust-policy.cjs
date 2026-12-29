'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {evaluate}=require('../../src/core/provenance-trust-policy.js');
function main(argv) {
  try {
    const [recordFile,artifactFile,publicKeyFile,policyFile]=argv;
    if (!policyFile) return 2;
    const read=p=>fs.readFileSync(path.resolve(p));
    const record=JSON.parse(read(recordFile).toString('utf8'));
    const policy=JSON.parse(read(policyFile).toString('utf8'));
    const result=evaluate({record,artifactBytes:read(artifactFile),publicKey:read(publicKeyFile).toString('utf8'),policy});
    process.stdout.write(JSON.stringify(result)+'\n');
    return result.exitCode;
  } catch(e) {
    process.stderr.write('provenance-trust-policy-invalid: '+(e.code||e.message)+'\n');
    return 2;
  }
}
if(require.main===module) process.exitCode=main(process.argv.slice(2));
module.exports={main};
