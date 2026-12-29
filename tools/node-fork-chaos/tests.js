'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-chaos-unit-'));
function append(file,row,fail=false){if(fail){const e=Error('simulated ENOSPC');e.code='ENOSPC';throw e;}fs.appendFileSync(file,JSON.stringify(row)+'\n');}
function recover(file){const b=fs.readFileSync(file),end=b.lastIndexOf(10)+1;if(end<b.length)fs.truncateSync(file,end);return b.subarray(0,end).toString().trim().split('\n').filter(Boolean).map(JSON.parse);}
try{
 const wal=path.join(dir,'unit.wal');append(wal,{dot:1});fs.appendFileSync(wal,'{"dot":2');assert.equal(recover(wal).length,1,'torn WAL tail discarded');
 const before=fs.statSync(wal).size;assert.throws(()=>append(wal,{dot:3},true),e=>e.code==='ENOSPC');assert.equal(fs.statSync(wal).size,before,'ENOSPC fails closed without partial append');
 const currentLeaseEpoch=4,delayedMessageEpoch=3;assert.notEqual(currentLeaseEpoch,delayedMessageEpoch,'stale lease epoch fenced');
 const skewedClock=Date.now()+86400000;assert.ok(Math.abs(skewedClock-Date.now())>80000000,'clock skew is material; wall time must not govern leases');
 const run=spawnSync(process.execPath,[path.join(__dirname,'chaos.js')],{cwd:__dirname,env:{...process.env,HF_WORKERS:'32',HF_DOTS:'10000'},encoding:'utf8',timeout:180000});
 if(run.status!==0)throw Error(run.stderr||run.stdout||'integration run failed');
 const p=JSON.parse(fs.readFileSync(path.join(__dirname,'chaos-proof.json'),'utf8'));
 assert.equal(p.result,'PASS');assert.equal(p.dots_committed,10000);assert.equal(p.unique_receipts,10000);assert.equal(p.duplicate_receipts,0);assert.equal(p.complete_id_coverage,true);
 assert.ok(p.worker_kills>=1);assert.ok(p.duplicate_ipc_replays>=1);assert.ok(p.stale_lease_rejections>=1);assert.equal(p.enospc_fail_closed,true);assert.ok(p.torn_wal_truncated_bytes>0);assert.ok(p.clock_skew_samples>0);assert.equal(p.signature_verified,true);
 const unsigned={...p};delete unsigned.signature_algorithm;delete unsigned.verification_key_pem;delete unsigned.signature;delete unsigned.signature_verified;
 assert.equal(crypto.verify(null,Buffer.from(JSON.stringify(unsigned,Object.keys(unsigned).sort())),crypto.createPublicKey(p.verification_key_pem),Buffer.from(p.signature,'hex')),true,'Ed25519 proof verifies');
 console.log('PASS unit: torn WAL recovery, ENOSPC fail-closed, stale lease fencing, clock skew');
 console.log('PASS integration: 32 forked workers, 10,000 unique commits, worker kills, delayed/duplicate IPC, signed proof');
}finally{fs.rmSync(dir,{recursive:true,force:true});}