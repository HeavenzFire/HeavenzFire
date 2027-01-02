'use strict';
const http=require('node:http');const {URL}=require('node:url');
const { assertLoopbackUrl, strictLocalOnly } = require('../EgressGateway/strict-local-policy.cjs');
const HOST='127.0.0.1';const PORT=Number(process.env.HEAVENZFIRE_AI_PORT||11800);
const BACKEND=String(process.env.HEAVENZFIRE_AI_BACKEND||'openai-compatible').toLowerCase();
const OLLAMA=(process.env.HEAVENZFIRE_OLLAMA_BASE_URL||'http://127.0.0.1:11434').replace(/\/$/,'');
const OPENAI_BASE=(process.env.HEAVENZFIRE_OPENAI_BASE_URL||'http://127.0.0.1:11820').replace(/\/$/,'');
if(strictLocalOnly()){assertLoopbackUrl(OLLAMA,'ollama_backend');assertLoopbackUrl(OPENAI_BASE,'openai_compatible_backend')}
const MAX_BODY=1024*1024;const TIMEOUT_MS=Math.max(1000,Math.min(Number(process.env.HEAVENZFIRE_AI_TIMEOUT_MS||120000),300000));
const MODEL_ALIASES=Object.freeze({'heavenzfire-qwen-0.5b':'qwen2.5:0.5b','heavenzfire-gemma-1b':'gemma3:1b','heavenzfire-llama-1b':'llama3.2:1b'});
function resolveModel(name){return MODEL_ALIASES[name]||name;}
if(!['ollama','openai-compatible'].includes(BACKEND)){console.error('HEAVENZFIRE_AI_BACKEND must be ollama or openai-compatible');process.exit(2)}
function send(res,status,body){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','access-control-allow-origin':'http://127.0.0.1:8800','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'});res.end(JSON.stringify(body));}
function readBody(req){return new Promise((resolve,reject)=>{let s='',n=0;req.on('data',c=>{n+=c.length;if(n>MAX_BODY){reject(Object.assign(new Error('Request body exceeds 1 MiB'),{status:413}));req.destroy();return;}s+=c;});req.on('end',()=>{try{resolve(s?JSON.parse(s):{});}catch{reject(Object.assign(new Error('Invalid JSON body'),{status:400}));}});req.on('error',reject);});}
async function request(base,path,method='GET',body){const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),TIMEOUT_MS);try{const r=await fetch(base+path,{method,headers:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:ctl.signal});const t=await r.text();let data;try{data=JSON.parse(t)}catch{data={error:t.slice(0,2000)}}return {status:r.status,data};}finally{clearTimeout(timer)}}
const adapter={
 async models(){if(BACKEND==='ollama'){const x=await request(OLLAMA,'/api/tags');if(x.status!==200)throw Error('Ollama provider HTTP '+x.status);return (x.data.models||[]).map(m=>({id:m.name,object:'model',created:Math.floor(new Date(m.modified_at||Date.now()).getTime()/1000),owned_by:'local'}));}const x=await request(OPENAI_BASE,'/v1/models');if(x.status!==200)throw Error('OpenAI-compatible provider HTTP '+x.status);return x.data.data||[];},
 async chat(b){if(BACKEND==='ollama'){const selectedModel=resolveModel(b.model);const x=await request(OLLAMA,'/api/chat','POST',{model:selectedModel,messages:b.messages,stream:false,keep_alive:'2m',think:/^qwen3(?::|$)/i.test(selectedModel)?false:undefined,options:{num_predict:Math.max(1,Math.min(Number(b.max_tokens||512),4096)),num_ctx:2048,temperature:typeof b.temperature==='number'?b.temperature:0.2}});if(x.status!==200)return x;const m=x.data.message||{};const promptTokens=Number(x.data.prompt_eval_count)||0;const completionTokens=Number(x.data.eval_count)||0;return {status:200,data:{id:'hf-'+Date.now(),object:'chat.completion',created:Math.floor(Date.now()/1000),model:x.data.model||selectedModel,choices:[{index:0,message:{role:'assistant',content:m.content||''},finish_reason:x.data.done_reason||'stop'}],usage:{prompt_tokens:promptTokens,completion_tokens:completionTokens,total_tokens:promptTokens+completionTokens},heavenzfire:{provider:BACKEND,done:Boolean(x.data.done),done_reason:x.data.done_reason||null}}};}return request(OPENAI_BASE,'/v1/chat/completions','POST',{model:b.model,messages:b.messages,stream:false,max_tokens:Math.max(1,Math.min(Number(b.max_tokens||512),4096)),temperature:typeof b.temperature==='number'?b.temperature:0.2,response_format:b.response_format});}
};

async function streamChat(body, req, res) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const abort = () => { if (!res.writableEnded) controller.abort(); };
  req.on('aborted', abort);
  res.on('close', abort);
  const write = async value => {
    if (res.destroyed) throw new Error('client_disconnected');
    if (!res.write(value)) await new Promise((resolve, reject) => {
      const drain = () => { cleanup(); resolve(); };
      const close = () => { cleanup(); reject(new Error('client_disconnected')); };
      const cleanup = () => { res.off('drain', drain); res.off('close', close); };
      res.once('drain', drain);
      res.once('close', close);
    });
  };
  try {
    const ollama = BACKEND === 'ollama';
    const model = resolveModel(body.model);
    const upstream = await fetch(
      ollama ? OLLAMA + '/api/chat' : OPENAI_BASE + '/v1/chat/completions',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: ollama ? 'application/x-ndjson' : 'text/event-stream' },
        body: JSON.stringify(ollama
          ? { model, messages: body.messages, stream: true, keep_alive: '2m', options: { num_predict: Math.max(1, Math.min(Number(body.max_tokens || 512), 4096)), num_ctx: 2048, temperature: typeof body.temperature === 'number' ? body.temperature : 0.2 } }
          : { model: body.model, messages: body.messages, stream: true, max_tokens: Math.max(1, Math.min(Number(body.max_tokens || 512), 4096)), temperature: typeof body.temperature === 'number' ? body.temperature : 0.2, response_format: body.response_format }),
        signal: controller.signal,
        redirect: 'error',
        cache: 'no-store'
      }
    );
    if (!upstream.ok || !upstream.body) {
      const detail = (await upstream.text().catch(() => '')).slice(0, 1000);
      throw new Error('Streaming provider HTTP ' + upstream.status + (detail ? ': ' + detail : ''));
    }
    if (!ollama && !String(upstream.headers.get('content-type') || '').includes('text/event-stream')) {
      throw new Error('Upstream did not return text/event-stream.');
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-store',
      'access-control-allow-origin': 'http://127.0.0.1:8800',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-allow-headers': 'content-type,authorization',
      'x-accel-buffering': 'no'
    });
    if (!ollama) {
      const reader = upstream.body.getReader();
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        await write(Buffer.from(part.value));
      }
    } else {
      const reader = upstream.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      const send = async content => {
        if (!content) return;
        await write('data: ' + JSON.stringify({
          id: 'hf-gateway-' + Date.now(), object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: body.model,
          choices: [{ index: 0, delta: { content }, finish_reason: null }]
        }) + '\\n\\n');
      };
      let finished = false;
      while (!finished) {
        const part = await reader.read();
        if (part.done) break;
        buffer += decoder.decode(part.value, { stream: true });
        const lines = buffer.split('\\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.trim()) continue;
          const item = JSON.parse(line);
          if (item.error) throw new Error(String(item.error).slice(0, 200));
          await send(item.message?.content || '');
          if (item.done) { finished = true; break; }
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        const item = JSON.parse(buffer);
        if (item.error) throw new Error(String(item.error).slice(0, 200));
        await send(item.message?.content || '');
      }
      await write('data: [DONE]\\n\\n');
    }
    res.end();
  } catch (error) {
    if (!res.headersSent) throw error;
    if (controller.signal.aborted || res.destroyed) { if (!res.destroyed) res.destroy(); return; }
    try {
      await write('data: ' + JSON.stringify({ error: { message: String(error.message || 'stream_failed').slice(0, 240) } }) + '\\n\\n');
      await write('data: [DONE]\\n\\n');
      res.end();
    } catch { res.destroy(); }
  } finally {
    clearTimeout(timer);
    req.off('aborted', abort);
    res.off('close', abort);
  }
}

const server=http.createServer(async(req,res)=>{if(req.method==='OPTIONS'){res.writeHead(204,{'access-control-allow-origin':'http://127.0.0.1:8800','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'});return res.end()}const u=new URL(req.url,'http://127.0.0.1');try{
if(req.method==='GET'&&u.pathname==='/health'){try{const models=await adapter.models();return send(res,200,{ok:true,service:'heavenzfire-ai-gateway',provider:BACKEND,provider_status:'ready',upstream:BACKEND==='ollama'?OLLAMA:OPENAI_BASE,host:HOST,port:PORT,models:models.length,modelIds:models.map(m=>m.id),timeout_ms:TIMEOUT_MS});}catch(e){return send(res,503,{ok:false,service:'heavenzfire-ai-gateway',provider:BACKEND,provider_status:'unavailable',error:e.message,host:HOST,port:PORT,timeout_ms:TIMEOUT_MS});}}
if(req.method==='GET'&&u.pathname==='/v1/models'){try{return send(res,200,{object:'list',data:await adapter.models()})}catch(e){return send(res,502,{error:{message:e.message,type:'provider_error'}})}}
if(req.method==='GET'&&u.pathname==='/api/tags'){if(BACKEND!=='ollama')return send(res,200,{models:(await adapter.models()).map(m=>({name:m.id}))});try{const x=await request(OLLAMA,'/api/tags');return send(res,x.status,x.data)}catch(e){return send(res,502,{error:{message:e.message,type:'provider_error'}})}}
if(req.method==='POST'&&u.pathname==='/v1/chat/completions'){const b=await readBody(req);if(typeof b.model!=='string'||!b.model.trim())return send(res,400,{error:{message:'model is required',type:'invalid_request_error'}});if(!Array.isArray(b.messages)||!b.messages.length)return send(res,400,{error:{message:'messages must be a non-empty array',type:'invalid_request_error'}});if(b.stream===true){await streamChat(b,req,res);return;}const x=await adapter.chat(b);return send(res,x.status,x.status===200?x.data:{error:{message:x.data.error||'Provider request failed',type:'provider_error'}})}
if(req.method==='POST'&&['/api/chat','/api/generate'].includes(u.pathname)&&BACKEND==='ollama'){const b=await readBody(req);if(typeof b.model!=='string'||!b.model.trim())return send(res,400,{error:{message:'model is required',type:'invalid_request_error'}});const x=await request(OLLAMA,u.pathname,'POST',Object.assign({},b,{stream:false}));return send(res,x.status,x.data)}
return send(res,404,{error:{message:'Not found',type:'not_found'}});
}catch(e){if(res.headersSent){if(!res.writableEnded&&!res.destroyed)res.destroy();return;}return send(res,e.status||502,{error:{message:e.name==='AbortError'?'Inference provider timed out':e.message||'Gateway error',type:e.status===400?'invalid_request_error':'gateway_error'}})}});
server.on('clientError',(_,socket)=>socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'));
server.listen(PORT,HOST,()=>console.log(JSON.stringify({event:'listening',service:'heavenzfire-ai-gateway',host:HOST,port:PORT,backend:BACKEND,upstream:BACKEND==='ollama'?OLLAMA:OPENAI_BASE,timeout_ms:TIMEOUT_MS})));
