'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {appendMany,verifyLedger}=require('../swarm/execution-ledger.cjs');
const {canonical,digest,createAttestation,verifyAttestation,EXIT}=require('./closure-attestation.cjs');
function createPlan(v){const payload={schema:'heavenzfire.operator-action-plan.v1',readiness:{schema:v.schema,status:v.status,sha256:v.integrity.sha256},status:v.status,summary:{actionCount:1,blocking:false},actions:[{id:'confirm-readiness',priority:'P2',title:'Confirm readiness',detail:'All gates passed.',source:'status:PASS'}]};return {...payload,integrity:{sha256:digest(payload)}};}
function seal(payload){return {...payload,integrity:{sha256:digest(payload)}};}
function fixtures(dir,mode='none'){
 const queue=seal({schema:'heavenzfire.queue-drain.receipt.v1',generatedAt:'2026-12-29T00:00:00.000Z',source:{repository:'HeavenzFire/HeavenzFire',branch:'hardbake/local-orchestrator-dots'},staleAfterMs:43200000,summary:{total:0,stale:0,byPriority:{P0:0,P1:0,P2:0},byStatus:{}},runs:[]});
 const receipts=seal({schema:'heavenzfire.run-receipt-collector.v1',generatedAt:'2026-12-29T00:00:00.000Z',source:{provider:'github-actions-rest',repository:'HeavenzFire/HeavenzFire',branch:'hardbake/local-orchestrator-dots'},summary:{completedP0Runs:0,validRuns:0,invalidRuns:0,matchingArtifacts:0},runs:[]});
 const readiness=seal({schema:'heavenzfire.launch-readiness.v1',status:'PASS',criteria:{p0StaleAllowed:0,minimumSandboxRuns:10000,allP0ReceiptsValid:true},summary:{queueRuns:0,p0QueueRuns:0,p0StaleRuns:0,completedP0Runs:0,validP0Receipts:0,invalidP0Receipts:0,sandboxPassed:20000,sandboxFailed:0,sandboxTotal:20000},inputs:{queue:true,receipts:true,sandbox:true},findings:[],holds:[]});
 const actionPlan=createPlan(readiness);
 const ledgerFile=path.join(dir,'ledger.jsonl');
 const events=Array.from({length:10000},(_,i)=>({type:'dot',dotId:`dot-${String(i+1).padStart(5,'0')}`}));
 if(mode==='observed'){events.push({type:'inference',inferenceId:'fixture-inference',outcome:'success',provider:'test-fixture'});for(let i=1;i<=3;i++)events.push({type:'assignment',inferenceId:'fixture-inference',dotId:`dot-${String(i).padStart(5,'0')}`} );}
 appendMany(ledgerFile,events); assert.equal(verifyLedger(ledgerFile).dotsProcessed,10000);
 return {queue,receipts,readiness,actionPlan,ledgerFile};
}
for(const mode of ['none','observed']) test(`closure aggregates all five digests for 10k ${mode} inference path`,()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-closure-'));
 try{const f=fixtures(dir,mode),a=createAttestation(f,{now:Date.parse('2026-12-29T01:00:00Z'),repository:'HeavenzFire/HeavenzFire',branch:'hardbake/local-orchestrator-dots',head:'c396c959dd9f1e83f1ff3af7a3aca5c4679adb2b'});
 assert.equal(a.verdict,'CLOSED');assert.equal(a.exitCode,EXIT.CLOSED);assert.equal(verifyAttestation(a).valid,true);
 for(const k of ['queue','receipts','readiness','actionPlan','ledger'])assert.match(a.evidence[k].digest,/^[a-f0-9]{64}$/);
 assert.equal(a.evidence.ledger.dotsProcessed,10000);assert.equal(a.evidence.ledger.inferenceAttempts,mode==='observed'?1:0);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('tampered source evidence fails closure with integrity verdict',()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-closure-'));try{const f=fixtures(dir);f.queue.summary.total=1;const a=createAttestation(f);assert.equal(a.verdict,'FAIL');assert.equal(a.exitCode,EXIT.FAIL);assert.ok(a.blockers.some(x=>x.includes('digest_mismatch')));}finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('ledger tampering and incomplete dot count fail closed',()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-closure-'));try{const f=fixtures(dir);fs.appendFileSync(f.ledgerFile,'{broken}\n');const a=createAttestation(f);assert.equal(a.verdict,'FAIL');assert.ok(a.blockers.some(x=>x.startsWith('ledger:ledger_invalid:')));}finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('closure attestation detects its own tampering',()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-closure-'));try{const a=createAttestation(fixtures(dir));a.evidence.ledger.dotsProcessed=1;assert.equal(verifyAttestation(a).valid,false);}finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('readiness HOLD propagates to HOLD exit code',()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-closure-'));try{const f=fixtures(dir);const payload={...f.readiness,status:'HOLD',findings:[],holds:['sandbox_input_missing']};delete payload.integrity;f.readiness=seal(payload);f.actionPlan=createPlan(f.readiness);const a=createAttestation(f);assert.equal(a.verdict,'HOLD');assert.equal(a.exitCode,EXIT.HOLD);}finally{fs.rmSync(dir,{recursive:true,force:true});}});
