'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const WebSocket=require('ws');
const {createBridge,createToolApi}=require('./server.cjs');

const PHASE_TIMEOUT_MS=8000;
async function phase(name,work){
 console.error('[bridge-integration] '+name+' START');
 let timer;
 try{
  const value=await Promise.race([
   Promise.resolve().then(work),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('PHASE_TIMEOUT: '+name+' exceeded '+PHASE_TIMEOUT_MS+'ms')),PHASE_TIMEOUT_MS);})
  ]);
  console.error('[bridge-integration] '+name+' PASS');
  return value;
 }catch(error){
  console.error('[bridge-integration] '+name+' FAIL: '+String(error&&error.stack||error));
  throw error;
 }finally{clearTimeout(timer);}
}
function nextMessage(ws,label){
 return new Promise((resolve,reject)=>{
  const onMessage=raw=>{cleanup();try{resolve(JSON.parse(raw.toString()));}catch(error){reject(new Error(label+' invalid JSON: '+error.message));}};
  const onError=error=>{cleanup();reject(new Error(label+' websocket error: '+error.message));};
  const onClose=(code,reason)=>{cleanup();reject(new Error(label+' websocket closed: '+code+' '+reason.toString()));};
  const cleanup=()=>{ws.off('message',onMessage);ws.off('error',onError);ws.off('close',onClose);};
  ws.once('message',onMessage);ws.once('error',onError);ws.once('close',onClose);
 });
}
function openWebSocket(ws){
 return new Promise((resolve,reject)=>{
  const onOpen=()=>{cleanup();resolve();};
  const onError=error=>{cleanup();reject(error);};
  const onClose=(code,reason)=>{cleanup();reject(new Error('closed before open: '+code+' '+reason.toString()));};
  const cleanup=()=>{ws.off('open',onOpen);ws.off('error',onError);ws.off('close',onClose);};
  ws.once('open',onOpen);ws.once('error',onError);ws.once('close',onClose);
 });
}

test('local bridge authenticates exact extension origin and dispatches tool requests',async t=>{
 const token='integration-secret-'+'z'.repeat(32),extensionId='a'.repeat(32);
 assert.ok(Buffer.byteLength(token)>=32,'test token meets minimum length');
 assert.match(extensionId,/^[a-p]{32}$/,'test extension ID has Chrome ID shape');
 const bridge=createBridge({token,extensionId,port:0});
 let ws;
 const address=await phase('listen on loopback ephemeral port',()=>bridge.listen());
 console.error('[bridge-integration] listener address '+address.address+':'+address.port);
 t.after(async()=>{if(ws)ws.terminate();await bridge.close();});
 ws=new WebSocket('ws://127.0.0.1:'+address.port+'/bridge',{origin:'chrome-extension://'+extensionId});
 // Register message waiters before the open/send transitions: the server can
 // emit challenge immediately on upgrade and ready immediately after auth.
 const challengeWait=nextMessage(ws,'challenge');
 await phase('WebSocket TCP/HTTP upgrade open',()=>openWebSocket(ws));
 const challenge=await phase('receive server crypto challenge',()=>challengeWait);
 assert.equal(challenge.type,'challenge');
 const proof=crypto.createHmac('sha256',token).update(challenge.nonce).digest('hex');
 const readyWait=nextMessage(ws,'ready');
 ws.send(JSON.stringify({type:'authenticate',proof}));
 const ready=await phase('complete HMAC authentication and receive ready',()=>readyWait);
 assert.equal(ready.type,'ready');
 ws.on('message',raw=>{
  let message;
  try{message=JSON.parse(raw.toString());}catch(error){console.error('[bridge-integration] client received malformed request JSON: '+error.message);return;}
  if(message.type==='request')ws.send(JSON.stringify({type:'response',requestId:message.requestId,result:{ok:true,data:{tabs:[]}}}));
 });
 const api=createToolApi(bridge);
 const result=await phase('dispatch list_tabs request and await extension response',()=>api('list_tabs',{}));
 assert.deepEqual(JSON.parse(result.content[0].text),{tabs:[]});
 ws.terminate();
});

test('bridge rejects non-extension origins',async t=>{
 const token='integration-secret-'+'q'.repeat(32),bridge=createBridge({token,extensionId:'b'.repeat(32),port:0});
 const address=await phase('listen rejection fixture on loopback ephemeral port',()=>bridge.listen());
 let ws;
 t.after(async()=>{if(ws)ws.terminate();await bridge.close();});
 ws=new WebSocket('ws://127.0.0.1:'+address.port+'/bridge',{origin:'https://evil.example'});
 const code=await phase('receive forbidden-origin HTTP rejection',()=>new Promise(resolve=>{
  ws.once('unexpected-response',(_req,res)=>{const status=res.statusCode;res.destroy();resolve(status);});
  ws.once('error',()=>resolve(0));
 }));
 assert.equal(code,403);
});
