#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const file = path.resolve(__dirname, '../artifacts/inference-mesh/license-attestations.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const required = ['licenseExpression', 'evidenceUrl', 'evidenceSha256', 'reviewedBy', 'reviewedAt', 'scope'];
const errors = [];
for (const entry of data.attestations) {
  for (const field of required) {
    if (typeof entry[field] !== 'string' || !entry[field].trim() || entry[field].startsWith('PENDING_')) {
      errors.push(entry.repository + ': missing ' + field);
    }
  }
  if (entry.evidenceSha256 && !/^[a-f0-9]{64}$/i.test(entry.evidenceSha256)) {
    errors.push(entry.repository + ': evidenceSha256 must be a 64-character SHA-256');
  }
  if (entry.reviewedAt && Number.isNaN(Date.parse(entry.reviewedAt))) {
    errors.push(entry.repository + ': reviewedAt must be an ISO-8601 timestamp');
  }
  if (entry.useAllowed !== true) errors.push(entry.repository + ': useAllowed must be explicitly true');
}
if (data.attestations.length !== 8) errors.push('Exactly eight repository attestations are required');
const result = {
  schema: 'heavenzfire.inferencemesh.license-validation.v1',
  status: errors.length ? 'BLOCKED' : 'PASS',
  checked: data.attestations.length,
  errors,
  networkCalls: 0,
  modelPulls: 0
};
process.stdout.write(JSON.stringify(result, null, 2) + '\n');
if (errors.length && !process.argv.includes('--report-only')) process.exitCode = 1;
