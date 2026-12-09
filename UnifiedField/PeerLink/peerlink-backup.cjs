'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SNAPSHOT_NAME = 'peerlink.snapshot.json';
const JOURNAL_NAME = 'peerlink-events.jsonl';
const MANIFEST_NAME = 'manifest.json';
const SIGNATURE_NAME = 'manifest.signature.json';

function signingMaterial(options = {}) {
  const key = options.signingKey ?? options.verificationKey ?? process.env.HF_PEERLINK_BACKUP_SIGNING_KEY;
  const keyId = options.signingKeyId ?? options.verificationKeyId ?? process.env.HF_PEERLINK_BACKUP_KEY_ID ?? 'default';
  if (key === undefined || key === null || key === '') return { key: null, keyId };
  const bytes = Buffer.isBuffer(key) ? key : Buffer.from(String(key), 'utf8');
  if (bytes.length < 32) throw new Error('Backup signing key must contain at least 32 bytes');
  if (typeof keyId !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(keyId)) throw new Error('Backup signing key ID is invalid');
  return { key: bytes, keyId };
}

function signatureFor(manifest, key) {
  return crypto.createHmac('sha256', key).update(JSON.stringify(manifest)).digest('hex');
}

function signatureRequired(options = {}) {
  return options.requireSignature === true || process.env.HF_PEERLINK_BACKUP_REQUIRE_SIGNATURE === '1';
}

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function fsyncDirectory(directory) {
  if (process.platform === 'win32') return;
  const fd = fs.openSync(directory, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

function writeDurableFile(filePath, data, exclusive = false) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = filePath + '.tmp-' + process.pid + '-' + crypto.randomBytes(6).toString('hex');
  let fd;
  try {
    fd = fs.openSync(temporary, exclusive ? 'wx' : 'w', 0o600);
    fs.writeFileSync(fd, data);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temporary, filePath);
    fsyncDirectory(path.dirname(filePath));
  } catch (error) {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch {} }
    try { fs.unlinkSync(temporary); } catch {}
    throw error;
  }
}

function readRegularFile(filePath, label) {
  let stat;
  try { stat = fs.lstatSync(filePath); }
  catch { throw new Error('Backup ' + label + ' is missing'); }
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Backup ' + label + ' must be a regular file');
  return fs.readFileSync(filePath);
}

function validatePair(snapshotBytes, journalBytes) {
  let envelope;
  try { envelope = JSON.parse(snapshotBytes.toString('utf8')); }
  catch { throw new Error('Snapshot JSON is corrupt'); }
  if (!envelope || typeof envelope !== 'object' || !envelope.payload || typeof envelope.sha256 !== 'string') {
    throw new Error('Snapshot envelope is invalid');
  }
  const payloadBytes = Buffer.from(JSON.stringify(envelope.payload));
  const expected = Buffer.from(sha256(payloadBytes), 'hex');
  const supplied = Buffer.from(envelope.sha256, 'hex');
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) {
    throw new Error('Snapshot checksum mismatch');
  }
  const payload = envelope.payload;
  if (payload.format !== 'peerlink-snapshot' || ![1, 2].includes(payload.version) ||
      !Number.isSafeInteger(payload.sequence) || payload.sequence < 0 || !Array.isArray(payload.tasks) ||
      (payload.version === 2 && (!Number.isSafeInteger(payload.pruned_tasks_total) || payload.pruned_tasks_total < 0))) {
    throw new Error('Snapshot schema is invalid');
  }
  const taskIds = new Set();
  const idempotencyKeys = new Set();
  for (const task of payload.tasks) {
    if (!task || typeof task.task_id !== 'string' || !task.task_id ||
        typeof task.idempotency_key !== 'string' || !task.idempotency_key ||
        !['QUEUED', 'LEASED', 'COMPLETED', 'FAILED'].includes(task.status) ||
        taskIds.has(task.task_id) || idempotencyKeys.has(task.idempotency_key)) {
      throw new Error('Snapshot task state is invalid');
    }
    taskIds.add(task.task_id);
    idempotencyKeys.add(task.idempotency_key);
  }
  let expectedSequence = payload.sequence + 1;
  let journalEvents = 0;
  const lines = journalBytes.toString('utf8').split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    if (!lines[index]) continue;
    let event;
    try { event = JSON.parse(lines[index]); }
    catch { throw new Error('Journal JSON is corrupt at line ' + (index + 1)); }
    if (!event || typeof event !== 'object' || !Number.isSafeInteger(event.seq) || event.seq !== expectedSequence) {
      throw new Error('Journal sequence is not contiguous at line ' + (index + 1));
    }
    expectedSequence += 1;
    journalEvents += 1;
  }
  return {
    snapshotSequence: payload.sequence,
    journalEvents,
    lastSequence: expectedSequence - 1,
    snapshotTasks: payload.tasks.length,
    snapshotBytes: snapshotBytes.length,
    journalBytes: journalBytes.length
  };
}

function verifyBackup(backupPath, options = {}) {
  const directory = path.resolve(backupPath);
  const manifestBytes = readRegularFile(path.join(directory, MANIFEST_NAME), 'manifest');
  let manifest;
  try { manifest = JSON.parse(manifestBytes.toString('utf8')); }
  catch { throw new Error('Backup manifest JSON is corrupt'); }
  if (!manifest || manifest.format !== 'peerlink-backup' || manifest.version !== 1 ||
      typeof manifest.backup_id !== 'string' || !/^backup-[0-9]+-[0-9]+-[a-f0-9]{8}$/.test(manifest.backup_id) ||
      typeof manifest.created_at !== 'string' || !Number.isFinite(Date.parse(manifest.created_at)) ||
      path.basename(directory) !== manifest.backup_id ||
      !Number.isSafeInteger(manifest.snapshot_sequence) ||
      !Number.isSafeInteger(manifest.last_sequence) || !manifest.files ||
      !manifest.files[SNAPSHOT_NAME] || !manifest.files[JOURNAL_NAME]) {
    throw new Error('Backup manifest schema is invalid');
  }
  const signaturePath = path.join(directory, SIGNATURE_NAME);
  const hasSignature = fs.existsSync(signaturePath);
  const material = signingMaterial(options);
  if (!hasSignature && signatureRequired(options)) throw new Error('Backup signature is required but missing');
  if (hasSignature) {
    if (!material.key) throw new Error('Backup signature verification key is required');
    const signatureBytes = readRegularFile(signaturePath, 'signature');
    let signature;
    try { signature = JSON.parse(signatureBytes.toString('utf8')); }
    catch { throw new Error('Backup signature JSON is corrupt'); }
    if (!signature || signature.algorithm !== 'hmac-sha256' || signature.key_id !== material.keyId ||
        typeof signature.signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature.signature)) {
      throw new Error('Backup signature metadata is invalid or key ID does not match');
    }
    const expectedSignature = Buffer.from(signatureFor(manifest, material.key), 'hex');
    const suppliedSignature = Buffer.from(signature.signature, 'hex');
    if (expectedSignature.length !== suppliedSignature.length || !crypto.timingSafeEqual(expectedSignature, suppliedSignature)) {
      throw new Error('Backup manifest signature mismatch');
    }
  }
  const snapshotBytes = readRegularFile(path.join(directory, SNAPSHOT_NAME), 'snapshot');
  const journalBytes = readRegularFile(path.join(directory, JOURNAL_NAME), 'journal');
  for (const [name, bytes] of [[SNAPSHOT_NAME, snapshotBytes], [JOURNAL_NAME, journalBytes]]) {
    const expected = manifest.files[name];
    if (!Number.isSafeInteger(expected.bytes) || expected.bytes !== bytes.length ||
        typeof expected.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(expected.sha256) ||
        sha256(bytes) !== expected.sha256) {
      throw new Error('Backup ' + name + ' checksum or size mismatch');
    }
  }
  const pair = validatePair(snapshotBytes, journalBytes);
  if (manifest.snapshot_sequence !== pair.snapshotSequence || manifest.last_sequence !== pair.lastSequence) {
    throw new Error('Backup manifest sequence metadata mismatch');
  }
  return {
    ok: true,
    backup_id: manifest.backup_id,
    created_at: manifest.created_at,
    snapshot_sequence: pair.snapshotSequence,
    last_sequence: pair.lastSequence,
    journal_events: pair.journalEvents,
    snapshot_tasks: pair.snapshotTasks,
    snapshot_bytes: pair.snapshotBytes,
    journal_bytes: pair.journalBytes,
    authenticated: hasSignature,
    signature_algorithm: hasSignature ? 'hmac-sha256' : null,
    signature_key_id: hasSignature ? material.keyId : null
  };
}

function createBackup(options = {}) {
  const journalPath = path.resolve(options.journalPath || '');
  const snapshotPath = path.resolve(options.snapshotPath || (journalPath + '.snapshot.json'));
  const backupDirectory = path.resolve(options.backupDirectory || (journalPath + '.backups'));
  const maxBackups = Number(options.maxBackups ?? 5);
  const material = signingMaterial(options);
  if (signatureRequired(options) && !material.key) throw new Error('Backup signing key is required by policy');
  if (!options.journalPath || !Number.isSafeInteger(maxBackups) || maxBackups < 1 || maxBackups > 100) {
    throw new Error('createBackup requires journalPath and maxBackups from 1 to 100');
  }
  if (backupDirectory === journalPath || backupDirectory === snapshotPath) {
    throw new Error('Backup directory must differ from live state files');
  }
  const snapshotBytes = readRegularFile(snapshotPath, 'source snapshot');
  const journalBytes = fs.existsSync(journalPath) ? readRegularFile(journalPath, 'source journal') : Buffer.alloc(0);
  const pair = validatePair(snapshotBytes, journalBytes);
  fs.mkdirSync(backupDirectory, { recursive: true });
  const priorTimestamps = fs.readdirSync(backupDirectory)
    .map(name => name.match(/^backup-([0-9]+)-/)?.[1])
    .filter(Boolean)
    .map(Number)
    .filter(Number.isSafeInteger);
  const backupTimestamp = Math.max(Date.now(), ...priorTimestamps.map(value => value + 1));
  const createdAt = new Date(backupTimestamp).toISOString();
  const backupId = 'backup-' + backupTimestamp + '-' + pair.lastSequence + '-' + crypto.randomBytes(4).toString('hex');
  const temporaryDirectory = path.join(backupDirectory, '.' + backupId + '.tmp');
  const finalDirectory = path.join(backupDirectory, backupId);
  fs.mkdirSync(temporaryDirectory, { recursive: false, mode: 0o700 });
  try {
    writeDurableFile(path.join(temporaryDirectory, SNAPSHOT_NAME), snapshotBytes, true);
    writeDurableFile(path.join(temporaryDirectory, JOURNAL_NAME), journalBytes, true);
    const manifest = {
      format: 'peerlink-backup',
      version: 1,
      backup_id: backupId,
      created_at: createdAt,
      snapshot_sequence: pair.snapshotSequence,
      last_sequence: pair.lastSequence,
      files: {
        [SNAPSHOT_NAME]: { bytes: snapshotBytes.length, sha256: sha256(snapshotBytes) },
        [JOURNAL_NAME]: { bytes: journalBytes.length, sha256: sha256(journalBytes) }
      }
    };
    writeDurableFile(path.join(temporaryDirectory, MANIFEST_NAME), JSON.stringify(manifest, null, 2) + '\n', true);
    if (material.key) {
      const signature = { algorithm: 'hmac-sha256', key_id: material.keyId, signature: signatureFor(manifest, material.key) };
      writeDurableFile(path.join(temporaryDirectory, SIGNATURE_NAME), JSON.stringify(signature, null, 2) + '\n', true);
    }
    fsyncDirectory(temporaryDirectory);
    fs.renameSync(temporaryDirectory, finalDirectory);
    fsyncDirectory(backupDirectory);
    verifyBackup(finalDirectory, { verificationKey: material.key, verificationKeyId: material.keyId, requireSignature: signatureRequired(options) });
  } catch (error) {
    try { fs.rmSync(temporaryDirectory, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(finalDirectory, { recursive: true, force: true }); } catch {}
    throw error;
  }

  const entries = fs.readdirSync(backupDirectory, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && entry.name.startsWith('backup-'))
    .map(entry => {
      const fullPath = path.join(backupDirectory, entry.name);
      let created = 0;
      let modified = 0;
      try {
        created = Date.parse(JSON.parse(fs.readFileSync(path.join(fullPath, MANIFEST_NAME), 'utf8')).created_at) || 0;
        modified = fs.statSync(fullPath).mtimeMs;
      } catch {}
      return { fullPath, created, modified };
    })
    .sort((a, b) => b.created - a.created || b.modified - a.modified || b.fullPath.localeCompare(a.fullPath));
  for (const entry of entries.slice(maxBackups)) fs.rmSync(entry.fullPath, { recursive: true, force: true });
  fsyncDirectory(backupDirectory);
  return { ...verifyBackup(finalDirectory, { verificationKey: material.key, verificationKeyId: material.keyId, requireSignature: signatureRequired(options) }), path: finalDirectory, retained_backups: Math.min(entries.length, maxBackups) };
}

function restoreBackup(options = {}) {
  const backupPath = path.resolve(options.backupPath || '');
  const targetDirectory = path.resolve(options.targetDirectory || '');
  if (!options.backupPath || !options.targetDirectory) {
    throw new Error('restoreBackup requires backupPath and a new targetDirectory');
  }
  const verified = verifyBackup(backupPath, options);
  if (fs.existsSync(targetDirectory)) {
    const entries = fs.readdirSync(targetDirectory);
    if (entries.length !== 0) throw new Error('Restore target must be a new or empty directory; live state is never overwritten');
  }
  const parent = path.dirname(targetDirectory);
  fs.mkdirSync(parent, { recursive: true });
  const staging = targetDirectory + '.restore-' + crypto.randomBytes(6).toString('hex');
  fs.mkdirSync(staging, { recursive: false, mode: 0o700 });
  try {
    const snapshotBytes = readRegularFile(path.join(backupPath, SNAPSHOT_NAME), 'snapshot');
    const journalBytes = readRegularFile(path.join(backupPath, JOURNAL_NAME), 'journal');
    writeDurableFile(path.join(staging, SNAPSHOT_NAME), snapshotBytes, true);
    writeDurableFile(path.join(staging, JOURNAL_NAME), journalBytes, true);
    const restored = validatePair(
      readRegularFile(path.join(staging, SNAPSHOT_NAME), 'restored snapshot'),
      readRegularFile(path.join(staging, JOURNAL_NAME), 'restored journal')
    );
    if (restored.lastSequence !== verified.last_sequence) throw new Error('Restored pair does not match verified backup');
    if (fs.existsSync(targetDirectory) && fs.readdirSync(targetDirectory).length === 0) fs.rmdirSync(targetDirectory);
    fs.renameSync(staging, targetDirectory);
    fsyncDirectory(parent);
  } catch (error) {
    try { fs.rmSync(staging, { recursive: true, force: true }); } catch {}
    throw error;
  }
  return {
    ok: true,
    backup_id: verified.backup_id,
    target_directory: targetDirectory,
    snapshot_path: path.join(targetDirectory, SNAPSHOT_NAME),
    journal_path: path.join(targetDirectory, JOURNAL_NAME),
    last_sequence: verified.last_sequence
  };
}

if (require.main === module) {
  const [command, source, destination] = process.argv.slice(2);
  try {
    let result;
    if (command === 'verify' && source) {
      result = verifyBackup(source, { verificationKey: process.env.HF_PEERLINK_BACKUP_SIGNING_KEY, verificationKeyId: process.env.HF_PEERLINK_BACKUP_KEY_ID, requireSignature: process.env.HF_PEERLINK_BACKUP_REQUIRE_SIGNATURE === '1' });
    } else if (command === 'restore' && source && destination) {
      result = restoreBackup({ backupPath: source, targetDirectory: destination, verificationKey: process.env.HF_PEERLINK_BACKUP_SIGNING_KEY, verificationKeyId: process.env.HF_PEERLINK_BACKUP_KEY_ID, requireSignature: process.env.HF_PEERLINK_BACKUP_REQUIRE_SIGNATURE === '1' });
    } else {
      process.stderr.write('Usage:\n  node peerlink-backup.cjs verify <backup-directory>\n  node peerlink-backup.cjs restore <backup-directory> <new-state-directory>\n');
      process.exitCode = 2;
    }
    if (result) process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    process.exitCode = 1;
  }
}

module.exports = { createBackup, verifyBackup, restoreBackup };
