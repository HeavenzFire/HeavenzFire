#!/usr/bin/env node
'use strict';

// Read-only audit: workflow-file writeback requires a separately authorized workflow-capable credential.

const fs = require('node:fs');
const path = require('node:path');

const root = path.join(process.cwd(), '.github', 'workflows');
const files = fs.readdirSync(root).filter(name => /\.ya?ml$/i.test(name)).sort();
const audited = [];
const protectedLaunchCascade = [];
const missingConcurrency = [];

for (const name of files) {
  const source = fs.readFileSync(path.join(root, name), 'utf8');
  const workflowName = (source.match(/^name\s*:\s*["']?([^\r\n"'#]+)/m) || [])[1] || '';
  if (/(launch|cascade)/i.test(name) || /(launch|cascade)/i.test(workflowName)) {
    protectedLaunchCascade.push(name);
    continue;
  }
  audited.push(name);
  if (!/^concurrency\s*:/m.test(source)) missingConcurrency.push(name);
}

process.stdout.write(JSON.stringify({
  mode: 'read-only-audit',
  scanned: files.length,
  audited: audited.length,
  protectedLaunchCascade: protectedLaunchCascade.length,
  withConcurrency: audited.length - missingConcurrency.length,
  missingConcurrency: missingConcurrency.length,
  missingConcurrencyFiles: missingConcurrency,
  modifiedFiles: 0,
  pushedChanges: false
}, null, 2) + '\n');
