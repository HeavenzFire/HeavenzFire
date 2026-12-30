#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.join(process.cwd(), '.github', 'workflows');
const latestWins = [
  'concurrency:',
  '  group: ${{ github.workflow }}-${{ github.ref }}',
  '  cancel-in-progress: true'
].join('\n');

const files = fs.readdirSync(root)
  .filter(name => /\.ya?ml$/i.test(name))
  .sort();

const changed = [];
const protectedFiles = [];
const alreadyCompliant = [];
const preservedCustomConcurrency = [];

for (const name of files) {
  const file = path.join(root, name);
  const original = fs.readFileSync(file, 'utf8');
  const workflowName = (original.match(/^name\s*:\s*["']?([^\r\n"'#]+)/m) || [])[1] || '';
  if (/(launch|cascade)/i.test(name) || /(launch|cascade)/i.test(workflowName)) {
    protectedFiles.push(name);
    continue;
  }

  const lines = original.split(/\r?\n/);
  const start = lines.findIndex(line => /^concurrency\s*:/.test(line));
  if (start >= 0) {
    let end = start + 1;
    while (end < lines.length && (lines[end] === '' || /^[ \t]/.test(lines[end]))) end++;
    const current = lines.slice(start, end).join('\n');
    if (current === latestWins) {
      alreadyCompliant.push(name);
    } else {
      // Preserve workflow-specific concurrency semantics; only add the
      // standard latest-wins policy when a workflow has no concurrency block.
      preservedCustomConcurrency.push(name);
    }
    continue;
  } else {
    const nameLine = lines.findIndex(line => /^name\s*:/.test(line));
    lines.splice(nameLine >= 0 ? nameLine + 1 : 0, 0, ...latestWins.split('\n'));
  }

  fs.writeFileSync(file, lines.join('\n'), 'utf8');
  changed.push(name);
}

const result = {
  scanned: files.length,
  changed: changed.length,
  alreadyCompliant: alreadyCompliant.length,
  preservedCustomConcurrency: preservedCustomConcurrency.length,
  protectedLaunchCascade: protectedFiles.length,
  changedFiles: changed,
  protectedFiles
};
process.stdout.write(JSON.stringify(result, null, 2) + '\n');
if (changed.length === 0 && alreadyCompliant.length + preservedCustomConcurrency.length + protectedFiles.length !== files.length) {
  process.exitCode = 1;
}
