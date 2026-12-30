'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}
function digestManifest(manifest) {
  const copy = { ...manifest };
  delete copy.manifestSha256;
  return crypto.createHash('sha256').update(canonical(copy)).digest('hex');
}
function verifyInventory(manifest) {
  const merged = manifest.mergedSlices || [];
  const superseded = manifest.superseded || [];
  const accounted = [...merged.map(x => x[0]), ...superseded.map(x => x[0])].sort((a,b) => a-b);
  const expected = Array.from({length: 29}, (_,i) => i + 440);
  if (accounted.length !== expected.length || accounted.some((n,i) => n !== expected[i])) {
    throw new Error('freeze_manifest_pr_inventory_incomplete_or_duplicate');
  }
  if (merged.length !== 26 || merged.some(x => !Number.isInteger(x[0]) || !/^[a-f0-9]{40}$/.test(x[2] || ''))) {
    throw new Error('freeze_manifest_merged_slice_invalid');
  }
  if (!manifest.freeze?.enabled || manifest.freeze.policy !== 'reject_unlisted_changes') {
    throw new Error('freeze_policy_not_enabled');
  }
}
function evaluateFreeze(manifest, changedPaths) {
  if (!Array.isArray(changedPaths)) throw new TypeError('changed_paths_array_required');
  verifyInventory(manifest);
  const actual = digestManifest(manifest);
  if (actual !== manifest.manifestSha256) throw new Error('freeze_manifest_sha256_mismatch:actual=' + actual + ':expected=' + manifest.manifestSha256);
  const allowed = new Set(manifest.allowedChanges || []);
  const normalized = [...new Set(changedPaths.map(p => String(p).replace(/\\/g, '/')))].sort();
  const unsafe = normalized.filter(p => !p || p.startsWith('/') || p.split('/').includes('..'));
  if (unsafe.length) throw new Error('freeze_changed_path_invalid');
  const unlisted = normalized.filter(p => !allowed.has(p));
  return Object.freeze({ok: unlisted.length === 0, checked: normalized.length, unlisted, manifestSha256: actual});
}
if (require.main === module) {
  const args = process.argv.slice(2);
  const fileIndex = args.indexOf('--check-file');
  const manifestPath = args.includes('--manifest') ? args[args.indexOf('--manifest') + 1] : 'production-freeze/manifest.json';
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (fileIndex < 0 || !args[fileIndex + 1]) throw new Error('freeze_changed_paths_file_required');
  const paths = fs.readFileSync(args[fileIndex + 1], 'utf8').split(/\r?\n/).filter(Boolean);
  const result = evaluateFreeze(manifest, paths);
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  if (!result.ok) process.exitCode = 1;
}
module.exports = { canonical, digestManifest, verifyInventory, evaluateFreeze };
