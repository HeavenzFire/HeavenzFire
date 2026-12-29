'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');

const SCHEMA = 'heavenzfire.wave-parity-ledger.v1';
const EXIT = Object.freeze({ PARITY: 0, HOLD: 1, FAIL: 2, USAGE: 4, OPERATIONAL: 5 });
const WAVES = 10;
const SHARDS_PER_WAVE = 10;
const DOTS_PER_SHARD = 100;
const RECEIPTS_PER_WAVE = SHARDS_PER_WAVE * DOTS_PER_SHARD;
const TOTAL_DOTS = WAVES * RECEIPTS_PER_WAVE;
const MAX_RECEIPTS = TOTAL_DOTS * 2;
const OUTCOMES = Object.freeze(['completed', 'failed', 'cancelled']);
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function sha256(value) {
  return crypto.createHash('sha256')
    .update(typeof value === 'string' ? value : canonical(value), 'utf8')
    .digest('hex');
}

function slotKey(receipt) {
  return receipt.wave + ':' + receipt.shard + ':' + receipt.dot;
}

function compareReceipts(a, b) {
  return a.wave - b.wave || a.shard - b.shard || a.dot - b.dot ||
    (a.receiptId < b.receiptId ? -1 : a.receiptId > b.receiptId ? 1 : 0) ||
    (a.outcome < b.outcome ? -1 : a.outcome > b.outcome ? 1 : 0);
}

function createWaveParityLedger(input = {}) {
  if (!isRecord(input)) return failure(['input_must_be_object']);
  if (!Array.isArray(input.receipts) || input.receipts.length > MAX_RECEIPTS) {
    return failure(['receipts_must_be_array_max_20000']);
  }

  const errors = [];
  const normalized = [];
  for (let index = 0; index < input.receipts.length; index++) {
    const receipt = input.receipts[index];
    if (!isRecord(receipt) ||
        typeof receipt.receiptId !== 'string' || !ID.test(receipt.receiptId) ||
        !Number.isSafeInteger(receipt.wave) || receipt.wave < 1 || receipt.wave > WAVES ||
        !Number.isSafeInteger(receipt.shard) || receipt.shard < 1 || receipt.shard > SHARDS_PER_WAVE ||
        !Number.isSafeInteger(receipt.dot) || receipt.dot < 1 || receipt.dot > DOTS_PER_SHARD ||
        !OUTCOMES.includes(receipt.outcome)) {
      errors.push('receipt_' + index + '_invalid_fields');
      continue;
    }
    normalized.push({
      receiptId: receipt.receiptId,
      wave: receipt.wave,
      shard: receipt.shard,
      dot: receipt.dot,
      outcome: receipt.outcome
    });
  }
  if (errors.length) return failure(errors);

  normalized.sort(compareReceipts);
  const seenIds = new Set();
  const seenSlots = new Set();
  const accepted = [];
  const duplicates = [];
  for (const receipt of normalized) {
    const key = slotKey(receipt);
    const duplicateId = seenIds.has(receipt.receiptId);
    const duplicateSlot = seenSlots.has(key);
    if (duplicateId || duplicateSlot) {
      duplicates.push({
        receiptId: receipt.receiptId,
        wave: receipt.wave,
        shard: receipt.shard,
        dot: receipt.dot,
        reason: duplicateId && duplicateSlot ? 'duplicate_receipt_id_and_slot' :
          duplicateId ? 'duplicate_receipt_id' : 'duplicate_wave_shard_dot'
      });
      continue;
    }
    seenIds.add(receipt.receiptId);
    seenSlots.add(key);
    accepted.push(receipt);
  }

  const byWave = Array.from({ length: WAVES }, (_, index) => ({
    wave: index + 1,
    expectedReceipts: RECEIPTS_PER_WAVE,
    observedReceipts: 0,
    missingReceipts: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
    parity: 'MISSING',
    missingSlots: []
  }));

  for (const receipt of accepted) {
    const row = byWave[receipt.wave - 1];
    row.observedReceipts++;
    row[receipt.outcome]++;
  }

  const acceptedSlots = new Set(accepted.map(slotKey));
  for (const row of byWave) {
    for (let shard = 1; shard <= SHARDS_PER_WAVE; shard++) {
      for (let dot = 1; dot <= DOTS_PER_SHARD; dot++) {
        const key = row.wave + ':' + shard + ':' + dot;
        if (!acceptedSlots.has(key)) row.missingSlots.push({ shard, dot });
      }
    }
    row.missingReceipts = row.expectedReceipts - row.observedReceipts;
    row.parity = row.missingReceipts === 0 && row.observedReceipts === row.expectedReceipts
      ? 'MATCH' : 'MISMATCH';
  }

  const totals = {
    expectedReceipts: TOTAL_DOTS,
    observedReceipts: accepted.length,
    missingReceipts: byWave.reduce((sum, row) => sum + row.missingReceipts, 0),
    duplicateReceipts: duplicates.length,
    completed: accepted.filter(row => row.outcome === 'completed').length,
    failed: accepted.filter(row => row.outcome === 'failed').length,
    cancelled: accepted.filter(row => row.outcome === 'cancelled').length,
    matchingWaves: byWave.filter(row => row.parity === 'MATCH').length,
    mismatchingWaves: byWave.filter(row => row.parity !== 'MATCH').length
  };
  const verdict = duplicates.length ? 'FAIL' : totals.missingReceipts ? 'HOLD' : 'PARITY';
  const payload = {
    schema: SCHEMA,
    verdict,
    exitCode: EXIT[verdict],
    planOnly: true,
    dispatchPerformed: false,
    dispatchAuthorized: false,
    geometry: {
      waves: WAVES,
      shardsPerWave: SHARDS_PER_WAVE,
      dotsPerShard: DOTS_PER_SHARD,
      receiptsPerWave: RECEIPTS_PER_WAVE,
      totalDots: TOTAL_DOTS
    },
    totals,
    waves: byWave,
    duplicates,
    errors: [],
    receiptIdsAreEvidenceOnly: true
  };
  return { ...payload, integrity: { algorithm: 'SHA-256', sha256: sha256(payload) } };
}

function failure(errors) {
  const payload = {
    schema: SCHEMA,
    verdict: 'FAIL',
    exitCode: EXIT.FAIL,
    planOnly: true,
    dispatchPerformed: false,
    dispatchAuthorized: false,
    geometry: {
      waves: WAVES,
      shardsPerWave: SHARDS_PER_WAVE,
      dotsPerShard: DOTS_PER_SHARD,
      receiptsPerWave: RECEIPTS_PER_WAVE,
      totalDots: TOTAL_DOTS
    },
    totals: {
      expectedReceipts: TOTAL_DOTS,
      observedReceipts: 0,
      missingReceipts: TOTAL_DOTS,
      duplicateReceipts: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
      matchingWaves: 0,
      mismatchingWaves: WAVES
    },
    waves: [],
    duplicates: [],
    errors: [...new Set(errors)].sort(),
    receiptIdsAreEvidenceOnly: true
  };
  return { ...payload, integrity: { algorithm: 'SHA-256', sha256: sha256(payload) } };
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] === '--help') return { help: true };
    if (!['--input', '--output'].includes(argv[index]) || !argv[index + 1] ||
        argv[index + 1].startsWith('--') || args[argv[index].slice(2)]) {
      throw new Error('usage_invalid');
    }
    args[argv[index].slice(2)] = argv[++index];
  }
  if (!args.input) throw new Error('usage_requires_input');
  return args;
}

function main(argv) {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      process.stdout.write('node wave-parity-ledger.cjs --input receipts.json [--output ledger.json]\\n');
      return EXIT.PARITY;
    }
    const input = JSON.parse(fs.readFileSync(args.input, 'utf8'));
    const result = createWaveParityLedger(input);
    const output = JSON.stringify(result, null, 2) + '\\n';
    if (args.output) fs.writeFileSync(args.output, output, { flag: 'wx', mode: 0o600 });
    process.stdout.write(output);
    return result.exitCode;
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\\n');
    return String(error.message || error).startsWith('usage') ? EXIT.USAGE : EXIT.OPERATIONAL;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = {
  SCHEMA, EXIT, WAVES, SHARDS_PER_WAVE, DOTS_PER_SHARD,
  RECEIPTS_PER_WAVE, TOTAL_DOTS, MAX_RECEIPTS,
  canonical, sha256, createWaveParityLedger, parseArgs, main
};
