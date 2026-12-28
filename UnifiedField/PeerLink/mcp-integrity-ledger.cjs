'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SCHEMA = 'heavenzfire.mcp.integrity-chain.v1';
const ANCHOR_SCHEMA = 'heavenzfire.mcp.integrity-anchor.v1';
const ZERO_HASH = '0'.repeat(64);
const MAX_CHAIN_BYTES = 64 * 1024 * 1024;

function canonical(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('integrity_non_finite_number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error('integrity_data_must_be_plain_json');
  }
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function deriveKey(key) {
  const input = Buffer.isBuffer(key) ? key : Buffer.from(String(key || ''), 'utf8');
  if (input.length < 32) throw new Error('integrity_key_too_short');
  return crypto.createHmac('sha256', input).update('heavenzfire:mcp:integrity-chain:v1').digest();
}

function mac(key, value) {
  return crypto.createHmac('sha256', key).update(value).digest('hex');
}

function safeRegularFile(file) {
  let stat;
  try { stat = fs.lstatSync(file); }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink > 1) throw new Error('integrity_file_unsafe');
  return true;
}

function writeAtomic(file, content) {
  const temporary = file + '.' + process.pid + '.' + crypto.randomBytes(8).toString('hex') + '.tmp';
  let fd;
  try {
    fd = fs.openSync(temporary, 'wx', 0o600);
    fs.writeFileSync(fd, content, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temporary, file);
  } catch (error) {
    if (fd !== undefined) try { fs.closeSync(fd); } catch {}
    try { fs.unlinkSync(temporary); } catch {}
    throw error;
  }
}

function createIntegrityLedger(options) {
  if (!options || typeof options.directory !== 'string' || !options.directory) throw new Error('integrity_directory_required');
  const key = deriveKey(options.key);
  const directory = path.resolve(options.directory);
  fs.mkdirSync(directory, { recursive: true });
  const dirStat = fs.lstatSync(directory);
  if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) throw new Error('integrity_directory_unsafe');

  const chainPath = path.join(directory, 'mcp-integrity-chain.jsonl');
  const anchorPath = path.join(directory, 'mcp-integrity-anchor.json');
  let sequence = 0;
  let headHash = ZERO_HASH;
  let latestEvents = new Map();

  function anchorMac(seq, hash) {
    return mac(key, canonical({ schema: ANCHOR_SCHEMA, sequence: seq, headHash: hash }));
  }

  function saveAnchor() {
    const anchor = {
      schema: ANCHOR_SCHEMA,
      sequence,
      headHash,
      mac: anchorMac(sequence, headHash)
    };
    writeAtomic(anchorPath, JSON.stringify(anchor) + '\n');
  }

  function verifyInner() {
    const hasChain = safeRegularFile(chainPath);
    const hasAnchor = safeRegularFile(anchorPath);
    const allowRecovery = options.allowRecovery === true;
    const allowInitialize = options.allowInitialize === true;

    if (!hasChain && !hasAnchor) {
      if (!allowInitialize) throw new Error('integrity_chain_anchor_pair_missing');
      sequence = 0;
      headHash = ZERO_HASH;
      writeAtomic(chainPath, '');
      saveAnchor();
      return status();
    }
    if (!hasChain || !hasAnchor) {
      if (!allowRecovery) throw new Error('integrity_chain_anchor_pair_missing_recovery_requires_authentication');
      if (!hasChain && hasAnchor) {
        let survivingAnchor;
        try { survivingAnchor = JSON.parse(fs.readFileSync(anchorPath, 'utf8')); }
        catch { throw new Error('integrity_anchor_invalid_json'); }
        if (!survivingAnchor || survivingAnchor.schema !== ANCHOR_SCHEMA ||
            !Number.isSafeInteger(survivingAnchor.sequence) || survivingAnchor.sequence < 0 ||
            !/^[a-f0-9]{64}$/.test(survivingAnchor.headHash || '') ||
            !/^[a-f0-9]{64}$/.test(survivingAnchor.mac || '') ||
            !crypto.timingSafeEqual(Buffer.from(anchorMac(survivingAnchor.sequence, survivingAnchor.headHash), 'hex'), Buffer.from(survivingAnchor.mac, 'hex'))) {
          throw new Error('integrity_chain_recovery_requires_authenticated_backup');
        }
        sequence = survivingAnchor.sequence;
        headHash = survivingAnchor.headHash;
        writeAtomic(chainPath, '');
        return status();
      }
      // Chain exists but anchor is missing. Verify every event HMAC below before
      // recreating the anchor from the authenticated chain head.
    }

    const stat = fs.statSync(chainPath);
    if (stat.size > MAX_CHAIN_BYTES) throw new Error('integrity_chain_too_large');
    const raw = fs.readFileSync(chainPath, 'utf8');
    if (raw && !raw.endsWith('\n')) throw new Error('integrity_chain_truncated');
    const lines = raw ? raw.slice(0, -1).split('\n') : [];
    let expectedSequence = 0;
    let previousHash = ZERO_HASH;
    latestEvents = new Map();
    const hashes = new Map([[0, ZERO_HASH]]);
    if (lines.length > 0) {
      let firstRecord;
      try { firstRecord = JSON.parse(lines[0]); } catch { throw new Error('integrity_chain_invalid_json'); }
      if (Number.isSafeInteger(firstRecord.sequence) && firstRecord.sequence > 1 &&
          /^[a-f0-9]{64}$/.test(firstRecord.previousHash || '')) {
        // A recovery checkpoint continues from the authenticated surviving anchor.
        expectedSequence = firstRecord.sequence - 1;
        previousHash = firstRecord.previousHash;
        hashes.set(expectedSequence, previousHash);
      }
    }

    for (const line of lines) {
      if (!line) throw new Error('integrity_chain_blank_record');
      let record;
      try { record = JSON.parse(line); } catch { throw new Error('integrity_chain_invalid_json'); }
      if (!record || record.schema !== SCHEMA || record.sequence !== expectedSequence + 1 ||
          typeof record.timestamp !== 'string' || typeof record.kind !== 'string' ||
          !record.details || typeof record.details !== 'object' || Array.isArray(record.details) ||
          record.previousHash !== previousHash || !/^[a-f0-9]{64}$/.test(record.hash || '') ||
          !/^[a-f0-9]{64}$/.test(record.mac || '')) throw new Error('integrity_chain_record_invalid');

      const payload = {
        schema: record.schema,
        sequence: record.sequence,
        timestamp: record.timestamp,
        kind: record.kind,
        details: record.details,
        previousHash: record.previousHash
      };
      const expectedHash = sha256(canonical(payload));
      if (expectedHash !== record.hash || !crypto.timingSafeEqual(Buffer.from(mac(key, expectedHash), 'hex'), Buffer.from(record.mac, 'hex'))) {
        throw new Error('integrity_chain_authentication_failed');
      }
      expectedSequence = record.sequence;
      previousHash = record.hash;
      latestEvents.set(record.kind, record);
      hashes.set(expectedSequence, previousHash);
    }

    if (!hasAnchor) {
      sequence = expectedSequence;
      headHash = previousHash;
      saveAnchor();
      return status();
    }

    let anchor;
    try { anchor = JSON.parse(fs.readFileSync(anchorPath, 'utf8')); }
    catch { throw new Error('integrity_anchor_invalid_json'); }
    if (!anchor || anchor.schema !== ANCHOR_SCHEMA || !Number.isSafeInteger(anchor.sequence) ||
        anchor.sequence < 0 || !/^[a-f0-9]{64}$/.test(anchor.headHash || '') ||
        !/^[a-f0-9]{64}$/.test(anchor.mac || '') ||
        !crypto.timingSafeEqual(Buffer.from(anchorMac(anchor.sequence, anchor.headHash), 'hex'), Buffer.from(anchor.mac, 'hex'))) {
      throw new Error('integrity_anchor_authentication_failed');
    }
    if (lines.length === 0) {
      sequence = anchor.sequence;
      headHash = anchor.headHash;
      return status();
    }
    if (anchor.sequence > expectedSequence || hashes.get(anchor.sequence) !== anchor.headHash) {
      throw new Error('integrity_chain_rollback_or_anchor_mismatch');
    }

    sequence = expectedSequence;
    headHash = previousHash;
    if (anchor.sequence < sequence) saveAnchor();
    return status();
  }

  function append(kind, details = {}) {
    // Cross-process lock: two MCP instances must never append the same
    // sequence (the duplicate seq 70/71 that bricked startup Dec 28).
    const lockPath = path.join(directory, 'mcp-integrity.lock');
    let lockFd;
    for (let attempt = 0; attempt < 100; attempt++) {
      try { lockFd = fs.openSync(lockPath, 'wx', 0o600); break; }
      catch (e) {
        if (e.code !== 'EEXIST') throw e;
        try { if (Date.now() - fs.statSync(lockPath).mtimeMs > 30000) fs.unlinkSync(lockPath); } catch {}
        const until = Date.now() + 50; while (Date.now() < until) {}
      }
    }
    if (lockFd === undefined) throw new Error('integrity_lock_timeout');
    try { return appendLocked(kind, details); }
    finally { try { fs.closeSync(lockFd); } catch {} try { fs.unlinkSync(lockPath); } catch {} }
  }

  function appendLocked(kind, details = {}) {
    verifyInner();
    if (typeof kind !== 'string' || !/^[a-z][a-z0-9._-]{1,63}$/.test(kind)) throw new Error('integrity_event_kind_invalid');
    if (!details || typeof details !== 'object' || Array.isArray(details)) throw new Error('integrity_event_details_invalid');
    const cleanDetails = JSON.parse(canonical(details));
    const payload = {
      schema: SCHEMA,
      sequence: sequence + 1,
      timestamp: new Date().toISOString(),
      kind,
      details: cleanDetails,
      previousHash: headHash
    };
    const hash = sha256(canonical(payload));
    const record = { ...payload, hash, mac: mac(key, hash) };
    const line = JSON.stringify(record) + '\n';
    const fd = fs.openSync(chainPath, 'a', 0o600);
    try {
      fs.writeSync(fd, line, null, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    sequence = payload.sequence;
    headHash = hash;
    latestEvents.set(kind, record);
    saveAnchor();
    return status();
  }

  function status() {
    return { verified: true, sequence, headHash };
  }

  function latest(kind) {
    const record = latestEvents.get(kind);
    return record ? JSON.parse(JSON.stringify(record)) : null;
  }

  function verify() {
    try { return verifyInner(); }
    catch (error) {
      // Owner-authenticated recovery (-RecoverIntegrity): a present-but-invalid
      // chain/anchor pair must not brick startup forever. Quarantine both files
      // as evidence (never delete), then start a fresh authenticated chain.
      if (options.allowRecovery !== true || !/^integrity_/.test(String(error.message || ''))) throw error;
      // Only recover when the surviving anchor authenticates under the owner
      // key; a wrong key or forged anchor still fails closed.
      let anchorOk = false;
      try {
        const a = JSON.parse(fs.readFileSync(anchorPath, 'utf8'));
        anchorOk = a && a.schema === ANCHOR_SCHEMA && Number.isSafeInteger(a.sequence) &&
          /^[a-f0-9]{64}$/.test(a.headHash || '') && /^[a-f0-9]{64}$/.test(a.mac || '') &&
          crypto.timingSafeEqual(Buffer.from(anchorMac(a.sequence, a.headHash), 'hex'), Buffer.from(a.mac, 'hex'));
      } catch {}
      if (!anchorOk) throw error;
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      for (const file of [chainPath, anchorPath]) {
        try { fs.renameSync(file, file + '.quarantine-' + stamp); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      }
      sequence = 0; headHash = ZERO_HASH; latestEvents = new Map();
      writeAtomic(chainPath, ''); saveAnchor();
      append('integrity.recovered', { quarantined: stamp, reason: String(error.message).slice(0, 96) });
      return status();
    }
  }

  verify();
  return Object.freeze({ append, verify, status, latest, chainPath, anchorPath });
}

module.exports = { createIntegrityLedger, canonical };
