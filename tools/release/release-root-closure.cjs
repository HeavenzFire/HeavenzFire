'use strict';
const fs = require('node:fs');
const path = require('node:path');
const releaseSetCli = require('./signed-release-set.cjs');
const closure = require('../../src/core/release-root-closure.js');
function main(argv) {
  const [command, ...args] = argv;
  if (command === 'build') return releaseSetCli.main(args.length === 4 ? ['build', ...args] : ['build', ...args]);
  if (command === 'verify') {
    try {
      const [manifestFile, publicKeyFile, artifactRoot] = args;
      if (!artifactRoot) return 2;
      const manifest = JSON.parse(fs.readFileSync(path.resolve(manifestFile), 'utf8'));
      const result = closure.verifyRootClosure(manifest, {
        artifactRoot: path.resolve(artifactRoot),
        publicKey: fs.readFileSync(path.resolve(publicKeyFile), 'utf8')
      });
      process.stdout.write(JSON.stringify(result) + '\n');
      return result.exitCode;
    } catch (error) {
      process.stderr.write('release-root-closure-invalid: ' + (error.code || error.message) + '\n');
      return 2;
    }
  }
  process.stderr.write('usage: node tools/release/release-root-closure.cjs build <artifacts.json> <private.pem> <manifest.json> [iso-timestamp] | verify <manifest.json> <public.pem> <artifact-root>\n');
  return 2;
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = {main};
