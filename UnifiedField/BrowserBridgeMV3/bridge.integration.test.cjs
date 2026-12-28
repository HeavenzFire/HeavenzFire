'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const crypto=require('node:crypto');const WebSocket=require('ws');const{createBridge,createToolApi}=require('./server.cjs');
test('local bridge authenticates exact extension origin and dispatches tool requests',async t=>{
 const token='integration-secret-'+'z'.repeat(32),extensionId='a'.repeat(32);
 const bridge=createBridge({token,extensionId,port:0}),address=await bridge.listen();t.after(()=>bridge.close());
 const ws=new WebSocket('ws://127.0.0.1:'+address.port+'/bridge',{origin:'chrome-extension://'+extensionId});
 const challengePromise=new Promise(resolve=>ws.once('message',raw=>resolve(JSON.parse(raw.toString()))));
 await new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject);});
 const challenge=await challengePromise;
 const readyPromise=new Promise(resolve=>ws.once('message',raw=>resolve(JSON.parse(raw.toString()))));
 ws.send(JSON.stringify({type:'authenticate',proof:crypto.createHmac('sha256',token).update(challenge.nonce).digest('hex')}));
 const ready=await readyPromise;assert.equal(ready.type,'ready');
 ws.on('message',raw=>{const m=JSON.parse(raw.toString());if(m.type==='request')ws.send(JSON.stringify({type:'response',requestId:m.requestId,result:{ok:true,data:{tabs:[]}}}));});
 const api=createToolApi(bridge),result=await api('list_tabs',{});assert.deepEqual(JSON.parse(result.content[0].text),{tabs:[]});await new Promise(resolve=>{ws.once('close',resolve);ws.close();});
});
test('bridge rejects non-extension origins',async t=>{
 const token='integration-secret-'+'q'.repeat(32),bridge=createBridge({token,extensionId:'b'.repeat(32),port:0}),a=await bridge.listen();t.after(()=>bridge.close());
 const ws=new WebSocket('ws://127.0.0.1:'+a.port+'/bridge',{origin:'https://evil.example'});const code=await new Promise(resolve=>{ws.once('unexpected-response',(_req,res)=>resolve(res.statusCode));ws.once('error',()=>resolve(0));});assert.equal(code,403);
});
