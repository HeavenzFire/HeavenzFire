'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const net=require('node:net');
const path=require('node:path');

function validBodyState(){return{
 schemaVersion:'1.0.0',agentId:'agent-demo',embodimentId:'body-demo',modelVersion:'azazel-body-v1',timestamp:'2026-12-19T12:00:00Z',
 posture:{poseId:'neutral-standing',activityLevel:.25},
 physiology:[{field:'heart_rate',value:72,unit:'beats/min',sourceKind:'observed',sourceRef:'local-observation:demo-001',modelId:'sensor-adapter-v1',timestamp:'2026-12-19T12:00:00Z',uncertainty:{kind:'interval',lower:68,upper:76},validationState:'unvalidated'}],
 governance:{purpose:'local demonstration',consentScope:'demo-only',accessClass:'public-demo',retentionClass:'ephemeral',auditEventRef:'local-audit:demo-001'}
};}

async function freePort(){
 const server=net.createServer();
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const port=server.address().port;
 await new Promise(resolve=>server.close(resolve));
 return port;
}

test('HTTP body-state endpoint validates before replacing in-memory accepted state',async()=>{
 const port=await freePort();
 const root=path.resolve(__dirname,'..','..');
 const serverPath=path.join(__dirname,'avatar-body-server.cjs');
 const child=spawn(process.execPath,[serverPath],{
  cwd:root,
  env:{...process.env,HEAVENZFIRE_AVATAR_BODY_PORT:String(port)},
  stdio:'ignore'
 });
 const base='http://127.0.0.1:'+port;
 try{
  let healthy=false;
  for(let attempt=0;attempt<60;attempt++){
   if(child.exitCode!==null)throw new Error('avatar_body_server_exited:'+child.exitCode);
   try{const response=await fetch(base+'/health');if(response.ok){healthy=true;break;}}catch{}
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.equal(healthy,true,'Avatar Body server did not become healthy');
  const accepted=validBodyState();
  const post=await fetch(base+'/api/body-state',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(accepted)});
  assert.equal(post.status,201);
  assert.deepEqual((await post.json()).state,accepted);
  const duplicate=await fetch(base+'/api/body-state',{method:'POST',headers:{'content-type':'application/json'},body:'{"schemaVersion":"1.0.0","schemaVersion":"1.0.0"}'});
  assert.equal(duplicate.status,400);
  const readback=await fetch(base+'/api/body-state');
  assert.deepEqual((await readback.json()).state,accepted,'invalid input must not replace last accepted state');
  const oversized=await fetch(base+'/api/body-state',{method:'POST',headers:{'content-type':'application/json'},body:Buffer.alloc(65_537)});
  assert.equal(oversized.status,413);
 }finally{
  child.kill('SIGTERM');
  await new Promise(resolve=>{if(child.exitCode!==null)return resolve();child.once('exit',resolve);setTimeout(resolve,1000);});
 }
});
