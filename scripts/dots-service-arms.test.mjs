import test from 'node:test';
import assert from 'node:assert/strict';
import {makeLedger,verifyLedger,aggregateResults,ARMS} from './dots-service-arms.mjs';
test('ledger links sequential records',()=>{const r=makeLedger([{v:1},{v:2},{v:3}]);assert.equal(r[0].previous_hash,'0'.repeat(64));assert.equal(r[1].previous_hash,r[0].record_hash);assert.equal(verifyLedger(r),true);});
test('ledger detects content tampering',()=>{const r=makeLedger([{v:'safe'}]);r[0].entry.v='changed';assert.equal(verifyLedger(r),false);});
test('ledger rejects reordered records',()=>{const r=makeLedger([{v:1},{v:2}]);assert.equal(verifyLedger([r[1],r[0]]),false);});
test('aggregate requires all six arms and preserves abstentions',()=>{const rows=ARMS.map(arm=>({arm,status:['quality-gate','pbpk-diagnostic'].includes(arm)?'ABSTAIN':'PASS',completed_at:'2026-12-24T00:00:00.000Z',tests:{total:1,passed:1,failed:0},detail:{}}));const s=aggregateResults(rows);assert.equal(s.arm_count,6);assert.deepEqual(s.counts,{PASS:4,FAIL:0,ABSTAIN:2});assert.equal(s.ledger_verified,true);assert.throws(()=>aggregateResults(rows.slice(1)),/Missing/);});
