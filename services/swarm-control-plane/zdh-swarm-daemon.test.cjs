'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
let root,requests=[];
process.env.VORTEX_EDGE_TOKEN='sandbox-token';
test('ZDH outbox daemon registers and heartbeats sequentially without inference',async()=>{
 root=await fs.mkdtemp(path.join(os.tmpdir(),'hf-outbox-'));process.env.VORTEX_OUTBOX_DIR=root;
 const original=global.fetch;global.fetch=async(url,init)=>{requests.push({url,body:JSON.parse(init.body)});return new Response(JSON.stringify({ok:true}),{status:200,headers:{'content-type':'application/json'}});};
 try{
  const daemon=require('./zdh-swarm-daemon.cjs');
  await daemon.register();await daemon.heartbeat();
  assert.match(requests[0].url,/\/v1\/swarm\/workers\/register$/);assert.match(requests[1].url,/\/v1\/swarm\/workers\/heartbeat$/);
  assert.equal(requests[0].body.worker_kind,'service');assert.equal(requests[0].body.metadata.inference,false);
 }finally{global.fetch=original;}
});
test('outbox flush sends sequentially and archives only acknowledged receipts',async()=>{
 const original=global.fetch;const sent=[];
 try{
  for(let i=0;i<2;i++){const r={receipt_hash:String(i).padStart(64,'0'),seq:i+1};await fs.writeFile(path.join(root,i+'.json'),JSON.stringify(r));}
  global.fetch=async(url,init)=>{sent.push(JSON.parse(init.body).seq);return new Response(JSON.stringify({status:'inserted'}),{status:201,headers:{'content-type':'application/json'}});};
  const daemon=require('./zdh-swarm-daemon.cjs');assert.equal(await daemon.flushOutbox(),2);assert.deepEqual(sent,[1,2]);
  assert.deepEqual((await fs.readdir(path.join(root,'..','sent'))).sort(),['0.json','1.json']);
 }finally{global.fetch=original;}
});
test('failed ledger acknowledgement leaves receipt in outbox for retry',async()=>{
 const original=global.fetch;
 try{
  const file=path.join(root,'retry.json');await fs.writeFile(file,JSON.stringify({receipt_hash:'a'.repeat(64),seq:3}));
  global.fetch=async()=>new Response(JSON.stringify({error:'ledger_unavailable'}),{status:503,headers:{'content-type':'application/json'}});
  const daemon=require('./zdh-swarm-daemon.cjs');await assert.rejects(()=>daemon.flushOutbox(),/EDGE_HTTP_503/);assert.equal(await fs.readFile(file,'utf8').then(()=>true),true);
 }finally{global.fetch=original;await fs.rm(root,{recursive:true,force:true});}
});
