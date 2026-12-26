'use strict';

const { verifyLedger } = require('./supervisor.cjs');

function main(args) {
  if (args.length !== 1 || !args[0] || args[0].startsWith('--')) {
    process.stderr.write('usage: node verify-ledger.cjs <ledger-path>\n');
    return 2;
  }
  const result = verifyLedger(args[0]);
  if (!result.valid) {
    process.stdout.write(JSON.stringify({
      status: 'INVALID',
      entries: result.entries,
      line: result.line,
      reason: result.reason
    }) + '\n');
    return 1;
  }
  if (result.missing || result.empty || result.entries === 0) {
    process.stdout.write(JSON.stringify({
      status: 'EMPTY',
      entries: 0,
      reason: result.missing ? 'ledger_missing' : 'ledger_empty'
    }) + '\n');
    return 2;
  }
  process.stdout.write(JSON.stringify({
    status: 'VALID',
    entries: result.entries,
    head: result.head
  }) + '\n');
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main };
