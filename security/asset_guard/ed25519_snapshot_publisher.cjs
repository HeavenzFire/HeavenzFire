'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { canonicalize, sha256 } = require('./ed25519_trust_registry.cjs');

const MAX_SAFE = Number.MAX_SAFE_INTEGER;

function assertNoSymlinkPath(absolutePath) {
  const parsed = path.parse(absolutePath);
  let current = parsed.root;
  for (const part of absolutePath.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink()) throw new Error('snapshot_path_symlink');
  }
}

function publishPublicRegistrySnapshot({ registry, filePath, generation, now = () => Date.now() } = {}) {
  if (!registry || typeof registry.exportPublicRegistry !== 'function') throw new TypeError('registry_invalid');
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) throw new TypeError('snapshot_path_must_be_absolute');
  if (!Number.isSafeInteger(generation) || generation < 1 || generation > MAX_SAFE) throw new TypeError('snapshot_generation_invalid');
  if (typeof now !== 'function') throw new TypeError('snapshot_clock_invalid');

  const createdAt = now();
  if (!Number.isSafeInteger(createdAt) || createdAt < 0 || createdAt > MAX_SAFE) throw new TypeError('snapshot_time_invalid');

  const target = path.resolve(filePath);
  const directory = path.dirname(target);
  assertNoSymlinkPath(directory);
  try {
    const existing = fs.lstatSync(target);
    if (existing.isSymbolicLink()) throw new Error('snapshot_target_symlink');
    if (!existing.isFile()) throw new Error('snapshot_target_not_regular_file');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const entries = registry.exportPublicRegistry();
  if (!Array.isArray(entries) || entries.length === 0) throw new Error('snapshot_trust_anchor_required');
  const snapshot = {
    schemaVersion: 1,
    generation,
    createdAt,
    entries,
    entriesSha256: sha256(Buffer.from(canonicalize(entries), 'utf8'))
  };
  const serialized = canonicalize(snapshot) + '\n';
  const temporary = path.join(
    directory,
    '.' + path.basename(target) + '.' + process.pid + '.' + crypto.randomBytes(12).toString('hex') + '.tmp'
  );
  let fd;
  try {
    fd = fs.openSync(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
    fs.writeFileSync(fd, serialized, { encoding: 'utf8' });
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    // Recheck the directory and destination immediately before replacement.
    assertNoSymlinkPath(directory);
    try {
      const current = fs.lstatSync(target);
      if (current.isSymbolicLink() || !current.isFile()) throw new Error('snapshot_target_not_regular_file');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    fs.renameSync(temporary, target);
    const dirFd = fs.openSync(directory, fs.constants.O_RDONLY);
    try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
  } catch (error) {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
    try { fs.unlinkSync(temporary); } catch {}
    throw error;
  }
  return {
    path: target,
    generation,
    createdAt,
    entriesSha256: snapshot.entriesSha256,
    bytes: Buffer.byteLength(serialized, 'utf8')
  };
}

module.exports = { publishPublicRegistrySnapshot };
