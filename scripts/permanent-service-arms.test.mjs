import test from 'node:test';
import assert from 'node:assert/strict';
import { runArm } from './permanent-service-arms.mjs';
test('Dots worker emits a bounded evidence contract and recognizes its configured cron',()=>{const r=runArm('dots');assert.equal(r.status,'PASS');for(const k of ['owner','schedule','killCriteria','evidence','failClosed','operation'])assert.ok(r[k]);assert.match(r.evidenceSha256,/^[a-f0-9]{64}$/);const d=r.checks.find(x=>x.command[0]==='dots-schedule-audit');assert.equal(d.configured,true);assert.match(d.cron,/^\d+ \*\/\d+ \* \* \*$/);});
test('pediatric guardian keeps all eight execution and external-effect switches OFF',()=>{const r=runArm('pediatric');const g=r.checks.find(x=>x.command[0]==='guardian-switch-audit');assert.equal(g.ok,true);assert.ok(Object.values(g.flags).every(v=>v===false));});
test('unknown worker IDs are rejected',()=>assert.throws(()=>runArm('unbounded-agent'),/unknown_service_arm/));
