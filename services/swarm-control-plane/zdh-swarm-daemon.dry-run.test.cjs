'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
test('dry-run registers, heartbeats, and inspects outbox without network or file mutation',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'hf-dry-run-'));
 const prior={outbox:process.env.VORTEX_OUTBOX_DIR,dry:process.env.SWARM_DRY_RUN,token:process.env.VORTEX_EDGE_TOKEN};
 const outbox=path.join(root,'outbox');await fs.mkdir(outbox);process.env.VORTEX_OUTBOX_DIR=outbox;process.env.SWARM_DRY_RUN='1';delete process.env.VORTEX_EDGE_TOKEN;
 const original=global.fetch;let calls=0;global.fetch=async()=>{calls++;throw new Error('dry-run must not use network');};
 try{
  const receipt={receipt_hash:'a'.repeat(64),seq:1,repo:'HeavenzFire/HeavenzFire',branch:'test'};
  await fs.writeFile(path.join(outbox,'receipt.json'),JSON.stringify(receipt));
  const daemon=require('./zdh-swarm-daemon.cjs');
  assert.equal(daemon.DRY_RUN,true);
  assert.deepEqual(await daemon.register(),{dry_run:true,route:'/v1/swarm/workers/register'});
  assert.deepEqual(await daemon.heartbeat(),{dry_run:true,route:'/v1/swarm/workers/heartbeat'});
  assert.deepEqual(await daemon.flushOutbox(),{dry_run:true,examined:1,eligible:1});
  assert.equal(calls,0);
  assert.deepEqual(await fs.readdir(outbox),['receipt.json']);
  await assert.rejects(()=>fs.access(path.join(root,'sent')));
 }finally{
  global.fetch=original;await fs.rm(root,{recursive:true,force:true});
  if(prior.outbox===undefined)delete process.env.VORTEX_OUTBOX_DIR;else process.env.VORTEX_OUTBOX_DIR=prior.outbox;
  if(prior.dry===undefined)delete process.env.SWARM_DRY_RUN;else process.env.SWARM_DRY_RUN=prior.dry;
  if(prior.token===undefined)delete process.env.VORTEX_EDGE_TOKEN;else process.env.VORTEX_EDGE_TOKEN=prior.token;
 }
});
