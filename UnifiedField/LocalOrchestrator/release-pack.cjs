'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
function sha256(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
function sealReleasePack({ root = process.cwd(), manifestPath = 'release-pack/manifest.json' } = {}) {
  const absoluteManifest = path.resolve(root, manifestPath);
  const manifest = JSON.parse(fs.readFileSync(absoluteManifest, 'utf8'));
  manifest.artifacts = manifest.artifacts.map(item => {
    const absolute = path.resolve(root, item.path);
    if (!absolute.startsWith(path.resolve(root) + path.sep) || !fs.existsSync(absolute)) throw new Error('release_artifact_missing_or_unsafe');
    return { ...item, sha256: sha256(absolute) };
  });
  fs.writeFileSync(absoluteManifest, JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}
function verifyReleasePack({ root = process.cwd(), manifestPath = 'release-pack/manifest.json' } = {}) {
  const manifest = JSON.parse(fs.readFileSync(path.resolve(root, manifestPath), 'utf8'));
  if (manifest.schema !== 'heavenzfire.release-pack.v1') throw new Error('release_manifest_schema_invalid');
  const results = manifest.artifacts.map(item => {
    const absolute = path.resolve(root, item.path);
    if (!absolute.startsWith(path.resolve(root) + path.sep)) throw new Error('release_artifact_path_escape');
    if (!fs.existsSync(absolute)) return { path: item.path, ok: false, reason: 'missing' };
    const actual = sha256(absolute);
    return { path: item.path, expected: item.sha256, actual, ok: /^[a-f0-9]{64}$/.test(item.sha256) && actual === item.sha256 };
  });
  return Object.freeze({ verified: results.every(x => x.ok), checked: results.length, results });
}
module.exports = { sealReleasePack, verifyReleasePack };
if (require.main === module) {
  const result = process.argv.includes('--seal') ? (sealReleasePack(), verifyReleasePack()) : verifyReleasePack();
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  if (!result.verified) process.exitCode = 1;
}
