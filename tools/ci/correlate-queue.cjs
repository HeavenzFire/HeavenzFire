'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const { evaluate } = require('../../src/core/ci-correlator.js');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith('--') || i + 1 >= argv.length) throw new Error('invalid_arguments');
    out[key.slice(2)] = argv[++i];
  }
  for (const key of ['manifest', 'receipt', 'checkpoint', 'manifest-public-key', 'receipt-public-key',
    'checkpoint-public-key', 'commit', 'queue-age-seconds', 'parent-hash']) {
    if (!out[key]) throw new Error('missing_' + key.replaceAll('-', '_'));
  }
  return out;
}

function main(argv) {
  try {
    const args = parseArgs(argv);
    const queueAgeSeconds = Number(args['queue-age-seconds']);
    if (!Number.isFinite(queueAgeSeconds) || queueAgeSeconds < 0) throw new Error('invalid_queue_age_seconds');
    const manifest = JSON.parse(fs.readFileSync(args.manifest, 'utf8'));
    const receipt = JSON.parse(fs.readFileSync(args.receipt, 'utf8'));
    const checkpoint = JSON.parse(fs.readFileSync(args.checkpoint, 'utf8'));
    const manifestPublicKey = crypto.createPublicKey(fs.readFileSync(args['manifest-public-key'], 'utf8'));
    const receiptPublicKey = crypto.createPublicKey(fs.readFileSync(args['receipt-public-key'], 'utf8'));
    const checkpointPublicKey = crypto.createPublicKey(fs.readFileSync(args['checkpoint-public-key'], 'utf8'));
    const result = evaluate(manifest, {
      manifestPublicKey, receiptPublicKey, checkpointPublicKey, receipt, checkpoint,
      expectedCommit: args.commit, expectedParentHash: args['parent-hash'],
      queueAgeMs: queueAgeSeconds * 1000
    });
    process.stdout.write(JSON.stringify(result) + '\n');
    return result.exitCode;
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    return 2;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { parseArgs, main };
