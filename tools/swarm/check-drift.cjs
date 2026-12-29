'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const { evaluate } = require('../../src/core/drift-detector.js');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (!flag.startsWith('--') || i + 1 >= argv.length || argv[i + 1].startsWith('--')) {
      throw new Error('invalid_arguments');
    }
    const key = flag.slice(2);
    if (!['report', 'public-key'].includes(key) || args[key]) {
      throw new Error('invalid_arguments');
    }
    args[key] = argv[++i];
  }
  for (const required of ['report', 'public-key']) {
    if (!args[required]) throw new Error('missing_' + required);
  }
  return args;
}

function main(argv) {
  try {
    const args = parseArgs(argv);
    const report = JSON.parse(fs.readFileSync(args.report, 'utf8'));
    const pem = fs.readFileSync(args['public-key'], 'utf8');
    const publicKey = crypto.createPublicKey(pem);
    const result = evaluate(report, { publicKey });
    process.stdout.write(JSON.stringify(result) + '\n');
    return result.exitCode;
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    return 2;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { parseArgs, main };
