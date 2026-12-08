'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('./power-automate-cloud-adapter.cjs');

async function withServer(fn,fetchImpl) {
 const server=createServer({token:'t'.repeat(40),inboxUrl:'http://127.0.0.1:18796/api/tasks',fetchImpl});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try { await fn('http://127.0.0.1:'+server.address().port); }
 finally { await new Promise(resolve=>server.close(resolve)); }
}
test('rejects unauthenticated cloud proposals',async()=>{
 await withServer(async base=>{
  const r=await fetch(base+'/v1/proposals',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({goal:'test'})});
  assert.equal(r.status,401);
 });
});
test('accepts bounded proposal and preserves approval boundary',async()=>{
 let captured;
 await withServer(async base=>{
  const r=await fetch(base+'/v1/proposals',{method:'POST',headers:{authorization:'Bearer '+'t'.repeat(40),'content-type':'application/json'},body:JSON.stringify({goal:'Run a harmless verification'})});
  assert.equal(r.status,201);
  const body=await r.json();
  assert.equal(body.status,'proposed');
  assert.equal(body.approvalState,'pending');
  assert.equal(body.executionStarted,false);
  assert.equal(captured.taskRecord.metadata.executionAllowed,false);
  assert.equal(captured.taskRecord.status,'proposed');
 },async(_url,options)=>{
  captured=JSON.parse(options.body);
  return {ok:true,status:201,json:async()=>({ok:true,taskId:captured.taskRecord.taskId,status:'proposed'})};
 });
});
test('rejects oversized goals',async()=>{
 await withServer(async base=>{
  const r=await fetch(base+'/v1/proposals',{method:'POST',headers:{authorization:'Bearer '+'t'.repeat(40),'content-type':'application/json'},body:JSON.stringify({goal:'x'.repeat(4001)})});
  assert.equal(r.status,400);
 });
});
