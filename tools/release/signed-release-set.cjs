'use strict';
const fs = require('node:fs');
const path = require('node:path');
const releaseSet = require('../../src/core/signed-release-set.js');
function main(argv) {
  try {
    const [command, ...args] = argv;
    if (command === 'build') {
      const [inputFile, privateKeyFile, outputFile, timestamp] = args;
      if (!outputFile) return 2;
      const source = JSON.parse(fs.readFileSync(path.resolve(inputFile),'utf8'));
      if (!Array.isArray(source)) return 2;
      const artifacts = source.map(item => ({name:item.name,bytes:fs.readFileSync(path.resolve(item.path))}));
      const manifest = releaseSet.build({artifacts,...(timestamp ? {timestamp} : {})},fs.readFileSync(path.resolve(privateKeyFile),'utf8'));
      fs.writeFileSync(path.resolve(outputFile),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
      process.stdout.write(JSON.stringify({decision:'accept',artifactCount:manifest.artifactCount,builderKeyId:manifest.builderKeyId})+'\n');
      return 0;
    }
    if (command === 'verify') {
      const [manifestFile, publicKeyFile, artifactRoot] = args;
      if (!artifactRoot) return 2;
      const manifest = JSON.parse(fs.readFileSync(path.resolve(manifestFile),'utf8'));
      const bytes = Object.create(null);
      for (const entry of manifest.artifacts || []) {
        if (!releaseSet.validName(entry.name)) return 2;
        bytes[entry.name] = fs.readFileSync(path.resolve(artifactRoot,...entry.name.split('/')));
      }
      const result = releaseSet.verify(manifest,{artifactBytesByName:bytes,publicKey:fs.readFileSync(path.resolve(publicKeyFile),'utf8')});
      process.stdout.write(JSON.stringify(result)+'\n');
      return result.exitCode;
    }
    process.stderr.write('usage: node tools/release/signed-release-set.cjs build <artifacts.json> <private.pem> <manifest.json> [iso-timestamp] | verify <manifest.json> <public.pem> <artifact-root>\n');
    return 2;
  } catch (e) { process.stderr.write('signed-release-set-invalid: '+(e.code || e.message)+'\n'); return 2; }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = {main};
