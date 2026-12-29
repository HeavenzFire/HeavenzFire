'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const { evaluate } = require('../../src/core/merge-quorum.js');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (!flag.startsWith('--') || i + 1 >= argv.length || argv[i + 1].startsWith('--')) {
      throw new Error('invalid_arguments');
    }
    args[flag.slice(2)] = argv[++i];
  }
  for (const required of ['quorum', 'keys', 'base-sha']) {
    if (!args[required]) throw new Error('missing_' + required);
  }
  return args;
}

function main(argv) {
  try {
    const args = parseArgs(argv);
    const quorum = JSON.parse(fs.readFileSync(args.quorum, 'utf8'));
    const keyData = JSON.parse(fs.readFileSync(args.keys, 'utf8'));
    const publicKeys = {};
    for (const [dotId, pem] of Object.entries(keyData)) {
      publicKeys[dotId] = crypto.createPublicKey(pem);
    }
    const outcome = evaluate(quorum, { expectedBaseSha: args['base-sha'], publicKeys });
    process.stdout.write(JSON.stringify(outcome) + '\n');
    return outcome.exitCode;
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    return 2;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { parseArgs, main };
