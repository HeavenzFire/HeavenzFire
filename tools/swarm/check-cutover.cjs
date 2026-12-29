'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const { evaluate } = require('../../src/core/cutover-index.js');

function parseArgs(argv) {
  const args = {};
  const allowed = ['index', 'public-key', 'evidence'];
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (!flag.startsWith('--') || i + 1 >= argv.length || argv[i + 1].startsWith('--')) {
      throw new Error('invalid_arguments');
    }
    const key = flag.slice(2);
    if (!allowed.includes(key) || Object.hasOwn(args, key)) throw new Error('invalid_arguments');
    args[key] = argv[++i];
  }
  for (const required of allowed) {
    if (!args[required]) throw new Error('missing_' + required);
  }
  return args;
}

function main(argv) {
  try {
    const args = parseArgs(argv);
    const index = JSON.parse(fs.readFileSync(args.index, 'utf8'));
    const evidence = JSON.parse(fs.readFileSync(args.evidence, 'utf8'));
    const publicKey = crypto.createPublicKey(fs.readFileSync(args['public-key'], 'utf8'));
    const outcome = evaluate(index, {
      publicKey,
      receiptTimestamp: evidence.receiptTimestamp,
      driftScore: evidence.driftScore,
      quorumHealth: evidence.quorumHealth
    });
    process.stdout.write(JSON.stringify(outcome) + '\n');
    return outcome.exitCode;
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    return 2;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { parseArgs, main };
