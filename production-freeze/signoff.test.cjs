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
 assert.equal(amendment.priorManifestSha256, 'bf3dfe2445c96bcad5728a84ff466372495e0fd5eeb02540777fbee107587071');
 assert.equal(amendment.baseCommit, '36d16e9386e5fc56950b66de3c22db6dba7f57e8');
 assert.deepEqual(amendment.paths, ['production-freeze/amendments/signoff-pack.v1.json','production-freeze/signoff/cutover-signoff.v1.json','production-freeze/signoff.test.cjs']);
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
