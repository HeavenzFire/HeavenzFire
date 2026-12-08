'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const { DispatchAdapter } = require('./gtie-dispatch-adapter.cjs');
const file = process.argv[2];
if (!file) throw new Error('Usage: node gtie-dispatch-replay.cjs <events.jsonl>');
const raw = fs.readFileSync(file);
const adapter = new DispatchAdapter();
const lines = raw.toString('utf8').split(/\r?\n/).filter(Boolean);
for (const line of lines) adapter.ingest(JSON.parse(line));
const snapshot = adapter.snapshot();
const output = {
  schema: 'heavenzfire.dispatch-replay.v1',
  source: file,
  sourceSha256: crypto.createHash('sha256').update(raw).digest('hex'),
  sourceEvents: lines.length,
  terminalRoleRecords: snapshot.records.length,
  pendingStarts: snapshot.pendingStarts,
  rejectedEvents: snapshot.rejectedEvents,
  errors: snapshot.errors,
  records: snapshot.records,
  laneSpecificLoadAvailable: false,
  workerIdentityAvailable: false
};
process.stdout.write(JSON.stringify(output, null, 2) + '\n');
if (snapshot.pendingStarts !== 0 || snapshot.rejectedEvents !== 0) process.exitCode = 1;
