#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const file = path.resolve(__dirname, '../artifacts/inference-mesh/license-attestations.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const expected = [
  'heavenzfire-inference-whisper',
  'heavenzfire-inference-embeddings',
  'heavenzfire-inference-ollama',
  'heavenzfire-inference-llama-cpp',
  'heavenzfire-inference-openai-compat',
  'heavenzfire-brain-samples-gpt',
  'heavenzfire-brain-samples-gemini',
  'heavenzfire-brain-samples-muse'
];
const required = ['licenseExpression', 'evidenceUrl', 'evidenceSha256', 'reviewedBy', 'reviewedAt', 'scope'];
const errors = [];
const entries = Array.isArray(data.attestations) ? data.attestations : [];
const seen = new Set();
for (const entry of entries) {
  if (!entry || typeof entry.repository !== 'string') {
    errors.push('attestation missing repository name');
    continue;
  }
  if (seen.has(entry.repository)) errors.push(entry.repository + ': duplicate attestation');
  seen.add(entry.repository);
  if (!expected.includes(entry.repository)) errors.push(entry.repository + ': unexpected repository');
  for (const field of required) {
    if (typeof entry[field] !== 'string' || !entry[field].trim() || entry[field].startsWith('PENDING_')) {
      errors.push(entry.repository + ': missing ' + field);
    }
  }
  if (entry.evidenceUrl && !/^https:\/\//i.test(entry.evidenceUrl)) errors.push(entry.repository + ': evidenceUrl must be HTTPS');
  if (entry.evidenceSha256 && !/^[a-f0-9]{64}$/.test(entry.evidenceSha256)) errors.push(entry.repository + ': evidenceSha256 must be a lowercase 64-character SHA-256');
  if (entry.reviewedAt && (Number.isNaN(Date.parse(entry.reviewedAt)) || !/^\\d{4}-\\d{2}-\\d{2}T/.test(entry.reviewedAt))) errors.push(entry.repository + ': reviewedAt must be an ISO-8601 timestamp');
  if (entry.useAllowed !== true) errors.push(entry.repository + ': useAllowed must be explicitly true');
}
for (const name of expected) if (!seen.has(name)) errors.push(name + ': attestation missing');
if (entries.length !== expected.length) errors.push('Exactly eight unique repository attestations are required');
const result = {
  schema: 'heavenzfire.inferencemesh.license-validation.v1',
  status: errors.length ? 'BLOCKED' : 'PASS',
  checked: entries.length,
  expectedRepositories: expected.length,
  errors,
  networkCalls: 0,
  modelPulls: 0
};
process.stdout.write(JSON.stringify(result, null, 2) + '\\n');
if (errors.length && !process.argv.includes('--report-only')) process.exitCode = 1;
