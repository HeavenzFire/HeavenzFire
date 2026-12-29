'use strict';

const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { verifySignedEvidenceAnchor } = require('./signed-evidence-anchor.cjs');

const ZERO_HASH = '0'.repeat(64);

function parseAuthorityJson(stdout) {
  try {
    const value = JSON.parse(stdout);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('shape');
    if (!Number.isSafeInteger(value.sequence) || value.sequence < 0 ||
        typeof value.anchorHash !== 'string' || !/^[a-f0-9]{64}$/.test(value.anchorHash)) {
      throw new Error('fields');
    }
    return value;
  } catch {
    throw new Error('checkpoint_authority_invalid_response');
  }
}

function createSQLiteCheckpointAuthority({
  databasePath,
  pythonExecutable = process.platform === 'win32' ? 'python' : 'python3',
  timeoutMs = 10000
} = {}) {
  if (typeof databasePath !== 'string' || !path.isAbsolute(databasePath)) {
    throw new TypeError('checkpoint_database_path_must_be_absolute');
  }
  if (typeof pythonExecutable !== 'string' || !pythonExecutable.trim()) {
    throw new TypeError('checkpoint_python_executable_invalid');
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60000) {
    throw new TypeError('checkpoint_timeout_invalid');
  }

  const repositoryRoot = path.resolve(__dirname, '../..');
  const resolvedDatabase = path.resolve(databasePath);
  const relativeDatabase = path.relative(repositoryRoot, resolvedDatabase);
  if (relativeDatabase === '' ||
      (relativeDatabase !== '..' && !relativeDatabase.startsWith('..' + path.sep) &&
       !path.isAbsolute(relativeDatabase))) {
    throw new TypeError('checkpoint_database_must_be_outside_repository');
  }
  const cliPath = path.resolve(__dirname, '../../pediatric-oncology-fund/checkpoint_authority_cli.py');

  function invoke(operation, request) {
    const child = spawnSync(
      pythonExecutable,
      [cliPath, resolvedDatabase, operation],
      {
        input: request === undefined ? undefined : JSON.stringify(request),
        encoding: 'utf8',
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
        shell: false
      }
    );
    if (child.error || child.status !== 0) {
      if (operation === 'consumeNonce' && String(child.stderr || '').trim() === 'NonceAlreadyConsumed') {
        throw new Error('nonce_already_consumed');
      }
      throw new Error('checkpoint_authority_unavailable_or_rejected');
    }
    if (operation === 'consumeNonce') {
      let result;
      try { result = JSON.parse(child.stdout); } catch {
        throw new Error('checkpoint_authority_invalid_response');
      }
      if (!result || result.consumed !== true) {
        throw new Error('checkpoint_authority_invalid_response');
      }
      return result;
    }
    return parseAuthorityJson(child.stdout);
  }

  return Object.freeze({
    current() {
      return invoke('current');
    },
    advance(request) {
      return invoke('advance', request);
    },
    consumeNonce(request) {
      return invoke('consumeNonce', request);
    }
  });
}

/**
 * Verify and consume a signed anchor against the independent SQLite authority.
 * The authority's current anchor hash is the only accepted predecessor. Signature,
 * manifest, ledger, repository, branch, commit and time checks all complete before
 * compare-and-swap advances the authority. Concurrent consumers race at the
 * authority; exactly one can advance from a given predecessor.
 */
function verifySignedEvidenceAnchorWithAuthority(envelope, {
  checkpointAuthority,
  minimumLedgerSequence = 1,
  ...trustContext
} = {}) {
  if (!checkpointAuthority || typeof checkpointAuthority.current !== 'function' ||
      typeof checkpointAuthority.advance !== 'function') {
    throw new TypeError('checkpoint_authority_required');
  }
  if (!Number.isSafeInteger(minimumLedgerSequence) || minimumLedgerSequence < 1) {
    throw new TypeError('minimum_ledger_sequence_invalid');
  }

  const current = checkpointAuthority.current();
  if (!current || !Number.isSafeInteger(current.sequence) || current.sequence < 0 ||
      typeof current.anchorHash !== 'string' || !/^[a-f0-9]{64}$/.test(current.anchorHash)) {
    throw new Error('checkpoint_authority_state_invalid');
  }
  if (current.sequence === 0 && current.anchorHash !== ZERO_HASH) {
    throw new Error('checkpoint_authority_genesis_invalid');
  }

  const verified = verifySignedEvidenceAnchor(envelope, {
    ...trustContext,
    minimumSequence: Math.max(minimumLedgerSequence, current.sequence + 1),
    expectedPreviousAnchorHash: current.anchorHash
  });

  const next = checkpointAuthority.advance({
    expectedSequence: current.sequence,
    expectedAnchorHash: current.anchorHash,
    sequence: verified.ledgerSequence,
    anchorHash: verified.anchorHash,
    repository: verified.repository,
    branch: verified.branch,
    commitSha: verified.commitSha,
    keyId: verified.keyId,
    recordedAt: verified.issuedAt
  });
  if (!next || next.sequence !== verified.ledgerSequence ||
      next.anchorHash !== verified.anchorHash ||
      next.previousAnchorHash !== current.anchorHash) {
    throw new Error('checkpoint_authority_advance_unconfirmed');
  }

  return Object.freeze({
    ...verified,
    checkpointSequence: next.sequence,
    checkpointLedgerSequence: verified.ledgerSequence,
    previousCheckpointHash: current.anchorHash,
    checkpointAuthorityAdvanced: true
  });
}

module.exports = {
  ZERO_HASH,
  createSQLiteCheckpointAuthority,
  verifySignedEvidenceAnchorWithAuthority
};
