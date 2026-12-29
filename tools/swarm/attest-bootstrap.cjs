'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const { evaluate } = require('../../src/core/bootstrap-attestor.js');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (!['--attestation', '--public-key', '--commit'].includes(flag) ||
        i + 1 >= argv.length || argv[i + 1].startsWith('--') || args[flag]) {
      throw new Error('invalid_arguments');
    }
    args[flag] = argv[++i];
  }
  if (!args['--attestation'] || !args['--public-key']) throw new Error('missing_required_argument');
  if (args['--commit'] && !/^[a-f0-9]{40}$/.test(args['--commit'])) throw new Error('invalid_commit');
  return args;
}

function main(argv) {
  try {
    const args = parseArgs(argv);
    const attestation = JSON.parse(fs.readFileSync(args['--attestation'], 'utf8'));
    const publicKey = crypto.createPublicKey(fs.readFileSync(args['--public-key'], 'utf8'));
    const result = evaluate(attestation, { publicKey, expectedCommitSha: args['--commit'] });
    process.stdout.write(JSON.stringify(result) + '\n');
    return result.exitCode;
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    return 2;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { parseArgs, main };
