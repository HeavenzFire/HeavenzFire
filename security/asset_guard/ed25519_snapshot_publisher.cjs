'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { canonicalize, sha256 } = require('./ed25519_trust_registry.cjs');

const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const MAX_SNAPSHOT_BYTES = 1_048_576;

function assertNoSymlinkPath(absolutePath) {
  const parsed = path.parse(absolutePath);
  let current = parsed.root;
  for (const part of absolutePath.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink()) throw new Error('snapshot_path_symlink');
  }
}

function currentGeneration(target) {
  let fd;
  try {
    fd = fs.openSync(target, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  } catch (error) {
    if (error.code === 'ENOENT') return 0;
    if (error.code === 'ELOOP') throw new Error('snapshot_target_symlink');
    throw error;
  }
  let current;
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_SNAPSHOT_BYTES) throw new Error('snapshot_target_not_bounded_regular_file');
    current = JSON.parse(fs.readFileSync(fd, 'utf8'));
  } catch {
    throw new Error('snapshot_existing_file_invalid');
  } finally {
    fs.closeSync(fd);
  }
  if (!current || typeof current !== 'object' || Array.isArray(current) ||
      Object.keys(current).sort().join(',') !== 'createdAt,entries,entriesSha256,generation,schemaVersion' ||
      current.schemaVersion !== 1 || !Number.isSafeInteger(current.generation) || current.generation < 1 ||
      !Number.isSafeInteger(current.createdAt) || current.createdAt < 0 ||
      !Array.isArray(current.entries) || current.entries.length === 0 ||
      typeof current.entriesSha256 !== 'string' ||
      current.entriesSha256 !== sha256(Buffer.from(canonicalize(current.entries), 'utf8'))) {
    throw new Error('snapshot_existing_file_invalid');
  }
  return current.generation;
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
  const lockPath = target + '.lock';
  const temporary = path.join(
    directory,
    '.' + path.basename(target) + '.' + process.pid + '.' + crypto.randomBytes(12).toString('hex') + '.tmp'
  );
  let lockFd;
  let tempFd;
  try {
    // A stale lock after a publisher crash intentionally blocks further writes;
    // an operator must inspect and remove it rather than risk concurrent rollback.
    lockFd = fs.openSync(lockPath, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
    assertNoSymlinkPath(directory);
    const previousGeneration = currentGeneration(target);
    if (generation <= previousGeneration) throw new Error('snapshot_generation_not_increasing');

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
    tempFd = fs.openSync(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
    fs.writeFileSync(tempFd, serialized, { encoding: 'utf8' });
    fs.fsyncSync(tempFd);
    fs.closeSync(tempFd);
    tempFd = undefined;
    assertNoSymlinkPath(directory);
    fs.renameSync(temporary, target);
    const dirFd = fs.openSync(directory, fs.constants.O_RDONLY);
    try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
    return {
      path: target,
      generation,
      createdAt,
      entriesSha256: snapshot.entriesSha256,
      bytes: Buffer.byteLength(serialized, 'utf8')
    };
  } catch (error) {
    if (tempFd !== undefined) {
      try { fs.closeSync(tempFd); } catch {}
    }
    try { fs.unlinkSync(temporary); } catch {}
    throw error;
  } finally {
    if (lockFd !== undefined) {
      try { fs.closeSync(lockFd); } catch {}
      try { fs.unlinkSync(lockPath); } catch {}
    }
  }
}

module.exports = { publishPublicRegistrySnapshot };
