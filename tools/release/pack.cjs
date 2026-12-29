'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const { build, verify } = require('../../src/core/release-pack.js');

function parseArgs(argv) {
  const args = {};
  const allowed = ['command', 'input', 'pack', 'private-key', 'public-key', 'output'];
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (!flag.startsWith('--') || i + 1 >= argv.length || argv[i + 1].startsWith('--')) {
      throw new Error('invalid_arguments');
    }
    const key = flag.slice(2);
    if (!allowed.includes(key) || Object.hasOwn(args, key)) throw new Error('invalid_arguments');
    args[key] = argv[++i];
  }
  if (!['build', 'verify'].includes(args.command)) throw new Error('command_must_be_build_or_verify');
  if (args.command === 'build' && (!args.input || !args['private-key'])) throw new Error('missing_build_arguments');
  if (args.command === 'verify' && (!args.pack || !args['public-key'])) throw new Error('missing_verify_arguments');
  return args;
}

function main(argv) {
  try {
    const args = parseArgs(argv);
    let outcome;
    if (args.command === 'build') {
      const input = JSON.parse(fs.readFileSync(args.input, 'utf8'));
      const privateKey = crypto.createPrivateKey(fs.readFileSync(args['private-key'], 'utf8'));
      const pack = build(input, privateKey);
      const serialized = JSON.stringify(pack, null, 2) + '\n';
      if (args.output) fs.writeFileSync(args.output, serialized, { flag: 'wx' });
      process.stdout.write(serialized);
      outcome = { exitCode: pack.readinessScore >= 0.90 ? 0 : 1 };
    } else {
      const pack = JSON.parse(fs.readFileSync(args.pack, 'utf8'));
      const publicKey = crypto.createPublicKey(fs.readFileSync(args['public-key'], 'utf8'));
      outcome = verify(pack, publicKey);
      process.stdout.write(JSON.stringify(outcome) + '\n');
    }
    return outcome.exitCode;
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    return 2;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { parseArgs, main };
