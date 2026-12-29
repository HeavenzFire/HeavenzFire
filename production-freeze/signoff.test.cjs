'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const canonical = value => value === null || typeof value !== 'object' ? JSON.stringify(value) : Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']' : '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
const digest = (value, field) => { const copy = { ...value }; delete copy[field]; return crypto.createHash('sha256').update(canonical(copy)).digest('hex'); };
const pack = JSON.parse(fs.readFileSync('production-freeze/signoff/cutover-signoff.v1.json', 'utf8'));
const manifest = JSON.parse(fs.readFileSync('production-freeze/manifest.json', 'utf8'));
const amendment = JSON.parse(fs.readFileSync('production-freeze/amendments/signoff-pack.v1.json', 'utf8'));
test('signoff pack and amendment canonical hashes verify deterministically', () => {
 assert.equal(digest(pack, 'packSha256'), pack.packSha256);
 assert.equal(digest(amendment, 'amendmentSha256'), amendment.amendmentSha256);
 assert.equal(manifest.amendments.at(-1).amendmentSha256, amendment.amendmentSha256);
 assert.equal(manifest.evidence.signoffPack.sha256, pack.packSha256);
});
test('signoff remains fail-closed until every required evidence gate and operator approval pass', () => {
 assert.equal(pack.status, 'NOT_APPROVED');
 assert.equal(pack.productionCutover, false);
 assert.ok(Object.values(pack.gates).some(v => v === 'PENDING_CI' || v === 'NOT_APPROVED'));
 assert.equal(pack.gates.operatorProductionApproval, 'NOT_APPROVED');
 assert.equal(manifest.signoff.approved, false);
});
test('signoff amendment is bound to the immediately prior freeze manifest', () => {
 assert.equal(amendment.priorManifestSha256, '3b54f8afe54788b514eb3b9e997d9a4d59b196f7619be45c7df3658d6a4ca9c2');
 assert.equal(amendment.baseCommit, '1188e03298e1fa76720930c95461870fe9d3c284');
 assert.deepEqual(amendment.paths, ['production-freeze/amendments/signoff-pack.v1.json','production-freeze/signoff/cutover-signoff.v1.json','production-freeze/signoff.test.cjs','production-freeze/README.md','production-freeze/manifest.json']);
});

test('final signoff enumerates the merged slice inventory and records the unmerged 10K proof honestly', () => {
 assert.equal(pack.mergedSlices.length, 26);
 assert.deepEqual(pack.mergedSlices, manifest.mergedSlices);
 assert.equal(pack.tenKProof.pr472.state, 'CLOSED_UNMERGED');
 assert.equal(pack.tenKProof.measuredResult, 'NOT_VERIFIED; no numeric P95, throughput, memory, or 10K fleet-capacity claim');
 assert.equal(pack.goNoGo, 'NO_GO');
 assert.equal(pack.operatorSteps.every(x => x.owner === 'Zach'), true);
 assert.ok(pack.blockers.length >= 4);
});

test('receipt tooling is merged but no receipt is claimed until its exact-checkout workflow succeeds', () => {
 assert.equal(pack.workflowEvidence.receiptChasePR475.state, 'MERGED');
 assert.equal(pack.workflowEvidence.receiptChasePR475.artifact, 'NOT_VERIFIED; run completion and exact checkout receipt upload required');
 assert.ok(pack.blockers.some(x => x.includes('PR #475')));
});

test('latest 10K Dots Core continuation is explicitly unmerged and unmeasured', () => {
 assert.equal(pack.tenKProof.pr477.state, 'CLOSED_UNMERGED');
 assert.equal(pack.tenKProof.pr477.measuredResult, 'NOT_VERIFIED');
 assert.ok(pack.blockers.some(x => x.includes('PR #477')));
 assert.equal(pack.currentSeparateOpenPRs[0][0], 422);
});

test('final pack accounts for all post-freeze merged work and latest unmerged 10K proof', () => {
 assert.equal(pack.mergedSlices.length, 26);
 assert.deepEqual(pack.mergedSlices, manifest.mergedSlices);
 assert.deepEqual(pack.additionalMergedWork.map(x => x.pr), [469,474,475,478,479,480,482]);
 assert.equal(pack.tenKProof.pr477.state, 'CLOSED_UNMERGED');
 assert.equal(pack.tenKProof.pr477.measuredResult, 'NOT_VERIFIED');
 assert.equal(pack.goNoGo, 'NO_GO');
 assert.ok(pack.blockers.some(x => x.includes('PR #478')));
 assert.equal(pack.workflowEvidence.swarmAdvancePR478.runs.queued.length + pack.workflowEvidence.swarmAdvancePR478.runs.pending.length, 12);
 assert.ok(pack.unmergedWork.some(x => x.pr === 477 && x.state === 'CLOSED_UNMERGED'));
});

test('latest dispatch adapter and manifest correction are accounted without claiming CI success', () => {
 assert.equal(pack.workflowEvidence.manifestHashFixPR479.state, 'MERGED');
 assert.equal(pack.workflowEvidence.swarmDispatchAdapterPR480.state, 'MERGED');
 assert.equal(pack.latestFreezeHead, 'a479f518b0dbaea7dd36a35fedac0aa1e6a96e31');
 assert.ok(pack.blockers.some(x => x.includes('PR #480')));
});

test('latest manifest hash-chain correction is accounted and still pending hosted validation', () => {
 assert.equal(pack.workflowEvidence.manifestHashChainPR482.state, 'MERGED');
 assert.ok(pack.blockers.some(x => x.includes('PR #482')));
 assert.equal(pack.latestFreezeHead, '1188e03298e1fa76720930c95461870fe9d3c284');
});
