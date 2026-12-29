'use strict';
const fs = require('node:fs');
const path = require('node:path');
const provenance = require('../../src/core/build-provenance.js');
function readJson(file) { return JSON.parse(fs.readFileSync(path.resolve(file),'utf8')); }
function main(argv) {
  const [command,...args] = argv;
  try {
    if (command === 'build') {
      const [contextFile,artifactFile,privateKeyFile,outputFile,timestamp] = args;
      if (!outputFile) return 2;
      const record = provenance.build({context:readJson(contextFile),artifactBytes:fs.readFileSync(path.resolve(artifactFile)),...(timestamp?{timestamp}:{})},fs.readFileSync(path.resolve(privateKeyFile),'utf8'));
      fs.writeFileSync(path.resolve(outputFile),JSON.stringify(record,null,2)+'\n',{flag:'wx',mode:0o600});
      process.stdout.write(JSON.stringify({decision:'accept',artifactSha256:record.artifactSha256,builderKeyId:record.builderKeyId})+'\n');
      return 0;
    }
    if (command === 'verify') {
      const [recordFile,contextFile,artifactFile,publicKeyFile] = args;
      if (!publicKeyFile) return 2;
      const result = provenance.verify(readJson(recordFile),{context:readJson(contextFile),artifactBytes:fs.readFileSync(path.resolve(artifactFile)),publicKey:fs.readFileSync(path.resolve(publicKeyFile),'utf8')});
      process.stdout.write(JSON.stringify(result)+'\n');
      return result.exitCode;
    }
    process.stderr.write('usage: node tools/release/build-provenance.cjs build <context.json> <artifact> <builder-private.pem> <record.json> [iso-timestamp] | verify <record.json> <context.json> <artifact> <builder-public.pem>\n');
    return 2;
  } catch (e) { process.stderr.write('build-provenance-invalid: '+(e.code||e.message)+'\n'); return 2; }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = {main};
