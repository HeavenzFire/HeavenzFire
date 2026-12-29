'use strict';
const fs = require('node:fs');
const path = require('node:path');
const releaseSet = require('./signed-release-set.js');
function invalid(reason) { return {ok:false,decision:'invalid',reason,exitCode:2}; }
function hold(reason) { return {ok:false,decision:'hold',reason,exitCode:1}; }
function inventory(root) {
  const rootStat = fs.lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new TypeError('release_root_must_be_real_directory');
  const files = [];
  function walk(directory, prefix) {
    for (const entry of fs.readdirSync(directory, {withFileTypes:true})) {
      const absolute = path.join(directory, entry.name);
      const relative = prefix ? prefix + '/' + entry.name : entry.name;
      const stat = fs.lstatSync(absolute);
      if (stat.isSymbolicLink()) throw new TypeError('release_root_symlink_forbidden:' + relative);
      if (stat.isDirectory()) walk(absolute, relative);
      else if (stat.isFile()) files.push(relative);
      else throw new TypeError('release_root_special_file_forbidden:' + relative);
    }
  }
  walk(root, '');
  return files.sort();
}
function verifyRootClosure(manifest, {artifactRoot, publicKey} = {}) {
  try {
    if (typeof artifactRoot !== 'string' || !artifactRoot || !publicKey) return invalid('release_root_verification_sources_missing');
    const root = path.resolve(artifactRoot);
    const actual = inventory(root);
    if (!manifest || !Array.isArray(manifest.artifacts)) return invalid('release_manifest_schema_invalid');
    const expected = manifest.artifacts.map(entry => entry && entry.name);
    if (actual.length !== expected.length) {
      const extra = actual.find(name => !expected.includes(name));
      if (extra) return hold('release_root_unlisted:' + extra);
    }
    const bytes = Object.create(null);
    for (const name of expected) {
      if (!releaseSet.validName(name)) return invalid('release_manifest_entry_invalid');
      const absolute = path.resolve(root, ...name.split('/'));
      const relative = path.relative(root, absolute);
      if (!relative || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return invalid('release_root_path_escape');
      if (!fs.existsSync(absolute)) continue;
      bytes[name] = fs.readFileSync(absolute);
    }
    const result = releaseSet.verify(manifest, {artifactBytesByName:bytes, publicKey});
    if (!result.ok) return result;
    if (actual.some(name => !expected.includes(name))) return hold('release_root_unlisted:' + actual.find(name => !expected.includes(name)));
    if (expected.some(name => !actual.includes(name))) return hold('release_root_artifact_missing:' + expected.find(name => !actual.includes(name)));
    return {...result, reason:'signed_release_root_closed', fileCount:actual.length};
  } catch (error) {
    return invalid(error.code || error.message || 'release_root_verification_failed');
  }
}
module.exports = {inventory, verifyRootClosure};
