'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');

const SCHEMA = 'heavenzfire.wave-admission-ledger.v1';
const EXIT = Object.freeze({ ADMIT: 0, HOLD: 1, FAIL: 2, USAGE: 4, OPERATIONAL: 5 });
const WAVES = 10;
const SHARDS_PER_WAVE = 10;
const DOTS_PER_SHARD = 100;
const DOTS_PER_WAVE = SHARDS_PER_WAVE * DOTS_PER_SHARD;
const TOTAL_DOTS = WAVES * DOTS_PER_WAVE;
const INFERENCE_STATES = new Set(['observed', 'completed']);

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function validateCapacity(input) {
  const errors = [];
  const capacityDots = input.capacityDots === undefined ? TOTAL_DOTS : input.capacityDots;
  if (!Number.isSafeInteger(capacityDots) || capacityDots < 0 || capacityDots > TOTAL_DOTS) {
    errors.push('capacity_dots_must_be_an_integer_between_0_and_10000');
  }
  const supplied = input.observedCapacity !== undefined && input.observedCapacity !== null;
  let occupiedDots = 0;
  let source = 'not-provided';
  if (supplied) {
    const observed = input.observedCapacity;
    if (!observed || typeof observed !== 'object' || Array.isArray(observed) ||
        !Number.isSafeInteger(observed.occupiedDots) || observed.occupiedDots < 0 ||
        observed.occupiedDots > TOTAL_DOTS ||
        typeof observed.source !== 'string' || !observed.source.trim()) {
      errors.push('observed_capacity_record_invalid');
    } else {
      occupiedDots = observed.occupiedDots;
      source = observed.source;
    }
  }
  return { capacityDots, occupiedDots, source, supplied, errors };
}

function validateInference(receipt) {
  if (receipt === undefined || receipt === null) {
    return { supplied: false, inferenceCount: 0, assignmentCount: 0, status: 'not-provided', digest: null, errors: [] };
  }
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt) ||
      typeof receipt.inferenceId !== 'string' || !receipt.inferenceId.trim() ||
      typeof receipt.provider !== 'string' || !receipt.provider.trim() ||
      !Number.isSafeInteger(receipt.inferenceCount) || receipt.inferenceCount < 0 ||
      !Number.isSafeInteger(receipt.assignmentCount) || receipt.assignmentCount < 0 ||
      typeof receipt.resultSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(receipt.resultSha256) ||
      (receipt.status !== undefined && !INFERENCE_STATES.has(receipt.status))) {
    return { supplied: true, inferenceCount: 0, assignmentCount: 0, status: 'invalid', digest: null, errors: ['inference_receipt_invalid'] };
  }
  const body = {
    inferenceId: receipt.inferenceId,
    provider: receipt.provider,
    inferenceCount: receipt.inferenceCount,
    assignmentCount: receipt.assignmentCount,
    resultSha256: receipt.resultSha256,
    status: receipt.status || 'observed'
  };
  return {
    supplied: true,
    ...body,
    digest: sha256(canonical(body)),
    errors: []
  };
}

function failure(errors) {
  const payload = {
    schema: SCHEMA,
    verdict: 'FAIL',
    exitCode: EXIT.FAIL,
    planOnly: true,
    dispatchPerformed: false,
    dispatchAuthorized: false,
    errors: [...new Set(errors)].sort(),
    capacity: { limitDots: 0, occupiedDots: 0, availableDots: 0, reservedDots: 0 },
    accounting: { admittedWaves: 0, deferredWaves: 0, admittedDots: 0, deferredDots: 0, inferenceCount: 0, assignmentCount: 0 },
    ledger: []
  };
  return { ...payload, integrity: { algorithm: 'SHA-256', sha256: sha256(canonical(payload)) } };
}

function createWaveAdmissionLedger(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return failure(['input_must_be_an_object']);
  const capacity = validateCapacity(input);
  const inference = validateInference(input.inferenceReceipt);
  const errors = [...capacity.errors, ...inference.errors];
  if (inference.errors.length) errors.push('inference_receipt_rejected');
  if (errors.length) return failure(errors);

  const availableDots = Math.max(0, capacity.capacityDots - capacity.occupiedDots);
  let remainingDots = availableDots;
  let reservedDots = 0;
  const ledger = [];
  for (let wave = 1; wave <= WAVES; wave++) {
    const admitted = remainingDots >= DOTS_PER_WAVE;
    const before = remainingDots;
    if (admitted) {
      remainingDots -= DOTS_PER_WAVE;
      reservedDots += DOTS_PER_WAVE;
    }
    ledger.push({
      sequence: wave,
      wave,
      shardCount: SHARDS_PER_WAVE,
      dotsPerShard: DOTS_PER_SHARD,
      requestedDots: DOTS_PER_WAVE,
      decision: admitted ? 'admit' : 'defer',
      reason: admitted ? 'capacity_reserved_in_plan' : 'insufficient_available_capacity',
      availableBefore: before,
      reservedDots: admitted ? DOTS_PER_WAVE : 0,
      availableAfter: remainingDots,
      dispatched: false
    });
  }

  const admittedWaves = ledger.filter(entry => entry.decision === 'admit').length;
  const deferredWaves = WAVES - admittedWaves;
  const verdict = deferredWaves ? 'HOLD' : 'ADMIT';
  const payload = {
    schema: SCHEMA,
    verdict,
    exitCode: EXIT[verdict],
    planOnly: true,
    dispatchPerformed: false,
    dispatchAuthorized: false,
    cohort: {
      totalDots: TOTAL_DOTS,
      waves: WAVES,
      shardsPerWave: SHARDS_PER_WAVE,
      totalShards: WAVES * SHARDS_PER_WAVE,
      dotsPerShard: DOTS_PER_SHARD,
      dotsPerWave: DOTS_PER_WAVE
    },
    capacity: {
      limitDots: capacity.capacityDots,
      occupiedDots: capacity.occupiedDots,
      availableDots: availableDots,
      reservedDots,
      remainingDots,
      observedCapacitySupplied: capacity.supplied,
      observedCapacitySource: capacity.source,
      reservationsArePlanningOnly: true
    },
    accounting: {
      admittedWaves,
      deferredWaves,
      admittedDots: admittedWaves * DOTS_PER_WAVE,
      deferredDots: deferredWaves * DOTS_PER_WAVE,
      inferenceReceiptSupplied: inference.supplied,
      inferenceCount: inference.supplied ? inference.inferenceCount : 0,
      assignmentCount: inference.supplied ? inference.assignmentCount : 0,
      inferenceStatus: inference.status,
      inferenceDigest: inference.digest,
      note: 'capacity reservations are deterministic planning records, not queue submissions; inference counts require an explicit valid receipt'
    },
    ledger
  };
  return { ...payload, integrity: { algorithm: 'SHA-256', sha256: sha256(canonical(payload)) } };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--help') return { help: true };
    if (!['--input', '--output'].includes(argv[i]) || !argv[i + 1] ||
        argv[i + 1].startsWith('--') || args[argv[i].slice(2)]) throw new Error('usage_invalid');
    args[argv[i].slice(2)] = argv[++i];
  }
  if (!args.input) throw new Error('usage_requires_input');
  return args;
}

function main(argv) {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      process.stdout.write('node wave-admission-ledger.cjs --input request.json [--output ledger.json]\n');
      return EXIT.ADMIT;
    }
    const input = JSON.parse(fs.readFileSync(args.input, 'utf8'));
    const result = createWaveAdmissionLedger(input);
    const output = JSON.stringify(result, null, 2) + '\n';
    if (args.output) fs.writeFileSync(args.output, output, { flag: 'wx', mode: 0o600 });
    process.stdout.write(output);
    return result.exitCode;
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    return String(error.message || error).startsWith('usage') ? EXIT.USAGE : EXIT.OPERATIONAL;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = {
  SCHEMA, EXIT, WAVES, SHARDS_PER_WAVE, DOTS_PER_SHARD, DOTS_PER_WAVE, TOTAL_DOTS,
  canonical, sha256, validateCapacity, validateInference, createWaveAdmissionLedger, parseArgs, main
};
