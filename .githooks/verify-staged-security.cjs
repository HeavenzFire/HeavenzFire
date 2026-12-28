'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const run = (args, options = {}) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options });
const branch = run(['branch', '--show-current']).trim();
if (!branch || branch === 'main' || branch === 'master') {
  process.stderr.write('SECURITY BLOCK: commits are permitted only on a named feature branch.\n');
  process.exit(1);
}

const staged = run(['diff', '--cached', '--name-only', '-z']).split('\0').filter(Boolean);
if (staged.length === 0) process.exit(0);

const forbiddenPath = /(^|\/)(\.env(?:\.|$)|.*\.(?:pem|p12|pfx|key|dpapi)|id_(?:rsa|ed25519)|.*(?:token|credential|secret)[-_].*\.(?:json|txt|log))$/i;
const secretPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\bsk-[A-Za-z0-9]{32,}\b/,
  /\bBearer\s+[A-Za-z0-9._~+\/-]{40,}/i
];

for (const file of staged) {
  if (forbiddenPath.test(file)) {
    process.stderr.write('SECURITY BLOCK: sensitive path staged: ' + file + '\n');
    process.exit(1);
  }
  let contents;
  try {
    contents = run(['show', ':' + file], { maxBuffer: 4 * 1024 * 1024 });
  } catch {
    process.stderr.write('SECURITY BLOCK: unable to inspect staged blob: ' + file + '\n');
    process.exit(1);
  }
  for (const pattern of secretPatterns) {
    if (pattern.test(contents)) {
      process.stderr.write('SECURITY BLOCK: likely credential material in staged file: ' + file + '\n');
      process.exit(1);
    }
  }
}

run(['diff', '--cached', '--check']);

const peerLinkChanged = staged.some(file => file.startsWith('UnifiedField/PeerLink/'));
if (peerLinkChanged) {
  const peerLink = path.join(root, 'UnifiedField', 'PeerLink');
  const syntaxTargets = staged.filter(file => file.startsWith('UnifiedField/PeerLink/') && file.endsWith('.cjs'));
  for (const file of syntaxTargets) {
    execFileSync(process.execPath, ['--check', path.join(root, file)], { cwd: root, stdio: 'inherit' });
  }
  const testEnv = { ...process.env };
  for (const key of Object.keys(testEnv)) {
    if (/^(?:GIT_DIR|GIT_WORK_TREE|GIT_INDEX_FILE|GIT_PREFIX|HF_MCP_|HF_BROWSER_)/.test(key)) delete testEnv[key];
  }
  const requiredTests = [
    'heavenzfire-mcp.test.cjs',
    'mcp-integrity-ledger.test.cjs',
    'heavenzfire-mcp-persistence.test.cjs',
  ];
  const missingTests = requiredTests.filter(file => !fs.existsSync(path.join(peerLink, file)));
  if (missingTests.length) throw new Error('Required PeerLink tests missing: ' + missingTests.join(', '));
  execFileSync(process.execPath, ['--test', '--test-concurrency=1', ...requiredTests.map(file => path.join(peerLink, file))], {
    cwd: root, stdio: 'inherit', env: testEnv
  });
}

process.stdout.write('SECURITY PASS: branch, staged-path, staged-secret, diff, and PeerLink test gates passed.\n');
