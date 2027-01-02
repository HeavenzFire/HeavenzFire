'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const net=require('node:net');
const path=require('node:path');
const {spawn}=require('node:child_process');
const ENTRY=path.join(__dirname,'heavenzfire-ai-gateway.cjs');

async function freePort(){
  const server=net.createServer();
  await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',error=>error?reject(error):resolve()));
  const port=server.address().port;
  await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  return port;
}

test('AI gateway preserves incremental SSE from its loopback inference-fabric upstream',{timeout:30000},async t=>{
  let forwarded=null;
  const upstream=http.createServer(async(req,res)=>{
    const url=new URL(req.url,'http://127.0.0.1');
    if(req.method==='GET'&&url.pathname==='/v1/models'){
      res.writeHead(200,{'content-type':'application/json'});
      return res.end(JSON.stringify({data:[{id:'heavenzfire-unified'}]}));
    }
    if(req.method==='POST'&&url.pathname==='/v1/chat/completions'){
      let raw='';for await(const chunk of req)raw+=chunk;
      forwarded=JSON.parse(raw);
      if(forwarded.stream===true){
        res.writeHead(200,{'content-type':'text/event-stream; charset=utf-8'});
        res.write('data: {"choices":[{"delta":{"content":"first "}}]}\n\n');
        await new Promise(resolve=>setTimeout(resolve,25));
        return res.end('data: {"choices":[{"delta":{"content":"second"}}]}\n\ndata: [DONE]\n\n');
      }
      res.writeHead(200,{'content-type':'application/json'});
      return res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'nonstream'}}]}));
    }
    res.writeHead(404);res.end();
  });
  await new Promise(resolve=>upstream.listen(0,'127.0.0.1',resolve));
  const port=await freePort();
  const child=spawn(process.execPath,[ENTRY],{env:{...process.env,HEAVENZFIRE_AI_PORT:String(port),HEAVENZFIRE_AI_BACKEND:'openai-compatible',HEAVENZFIRE_OPENAI_BASE_URL:'http://127.0.0.1:'+upstream.address().port,HEAVENZFIRE_AI_TIMEOUT_MS:'10000'},stdio:'ignore'});
  const base='http://127.0.0.1:'+port;
  let ready=false;
  for(let i=0;i<100;i++){
    if(child.exitCode!==null)break;
    try{if((await fetch(base+'/health')).ok){ready=true;break;}}catch{}
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  if(!ready){child.kill();throw new Error('AI gateway failed to start');}
  t.after(async()=>{child.kill();await new Promise(resolve=>upstream.close(resolve));});
  const response=await fetch(base+'/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json',accept:'text/event-stream'},body:JSON.stringify({model:'heavenzfire-unified',messages:[{role:'user',content:'stream test'}],stream:true,max_tokens:64})});
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-type'),/text\/event-stream/);
  const raw=await response.text();
  assert.match(raw,/first /);
  assert.match(raw,/second/);
  assert.equal(forwarded.stream,true);
  assert.equal(forwarded.model,'heavenzfire-unified');
});
