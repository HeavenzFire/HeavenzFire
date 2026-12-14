'use strict';
const http=require('node:http'),crypto=require('node:crypto');
const {OllamaAdapter}=require('./ollama-adapter.cjs'),{SignedLedger}=require('./signed-ledger.cjs');
function send(res,status,data){const s=JSON.stringify(data);res.writeHead(status,{'content-type':'application/json; charset=utf-8','content-length':Buffer.byteLength(s),'cache-control':'no-store','x-content-type-options':'nosniff'});res.end(s);}
function body(req,limit=1048576){return new Promise((ok,no)=>{let s='',n=0;req.on('data',c=>{n+=c.length;if(n>limit){no(Object.assign(Error('request_too_large'),{status:413}));req.destroy();}else s+=c;});req.on('end',()=>{try{ok(s?JSON.parse(s):{});}catch{no(Object.assign(Error('invalid_json'),{status:400}));}});req.on('error',no);});}
function cosine(a,b){if(!Array.isArray(a)||!Array.isArray(b)||!a.length||a.length!==b.length)throw Error('embedding_dimension_mismatch');let d=0,x=0,y=0;for(let i=0;i<a.length;i++){d+=a[i]*b[i];x+=a[i]*a[i];y+=b[i]*b[i];}return x&&y?d/Math.sqrt(x*y):0;}
function createRouter(o={}){
 const host=o.host||'127.0.0.1';if(!['127.0.0.1','::1','localhost'].includes(host))throw Error('router_must_bind_to_loopback');
 const adapter=o.adapter||new OllamaAdapter({baseUrl:o.ollamaUrl||process.env.OLLAMA_BASE_URL||'http://127.0.0.1:11434',timeoutMs:o.timeoutMs||30000});
 const ledger=o.ledger||new SignedLedger(o.ledgerPath||process.env.HF_EVENT_LEDGER||'./.data/heavenzfire-events.ed25519.jsonl',{privateKeyPath:process.env.HF_LEDGER_PRIVATE_KEY,publicKeyPath:process.env.HF_LEDGER_PUBLIC_KEY});
 const chatModel=o.chatModel||process.env.HF_CHAT_MODEL||'qwen2.5:3b';
 const reasoningModel=o.reasoningModel||process.env.HF_REASONING_MODEL||chatModel;
 const codeModel=o.codeModel||process.env.HF_CODE_MODEL||chatModel;
 const embedModel=o.embeddingModel||process.env.HF_EMBED_MODEL||'';
 const server=http.createServer(async(req,res)=>{const u=new URL(req.url,'http://127.0.0.1');try{
  if(req.method==='GET'&&u.pathname==='/healthz')return send(res,200,{ok:true,service:'w3-13.1-router',bind:host,ledger:'ed25519'});
  if(req.method==='GET'&&u.pathname==='/readyz'){try{const t=await adapter.listModels();return send(res,200,{ok:true,ollama:true,model_count:Array.isArray(t.models)?t.models.length:0,chat_model:chatModel,reasoning_model:reasoningModel,code_model:codeModel,embedding_model_configured:!!embedModel});}catch(e){return send(res,503,{ok:false,ollama:false,error:e.message});}}
  if(req.method==='GET'&&u.pathname==='/v1/models'){const t=await adapter.listModels();return send(res,200,{object:'list',data:(t.models||[]).map(m=>({id:m.name,object:'model',owned_by:'local-ollama'}))});}
  if(req.method==='POST'&&u.pathname==='/v1/tasks'){
   const b=await body(req),kind=b.task_type||'reasoning',input=b.input;
   if(typeof input!=='string'||!input.trim()||input.length>100000)return send(res,400,{error:'input_must_be_nonempty_string_under_100k'});
   if(!['reasoning','code','chat'].includes(kind))return send(res,400,{error:'unsupported_task_type'});
   const model=b.model||(kind==='code'?codeModel:kind==='chat'?chatModel:reasoningModel),id=crypto.randomUUID(),trace=b.trace_id||id;
   await ledger.append({event_id:crypto.randomUUID(),occurred_at:new Date().toISOString(),trace_id:trace,task_id:id,worker:{id:'W3-13.1',scale:'micro'},event_type:'model.invoke.started',subject:{model_id:model},result:{status:'started'}});
   try{const r=await adapter.chat({model,messages:[{role:'user',content:input}],options:b.options||{}});
    await ledger.append({event_id:crypto.randomUUID(),occurred_at:new Date().toISOString(),trace_id:trace,task_id:id,worker:{id:'W3-13.1',scale:'micro'},event_type:'model.invoke.completed',subject:{model_id:r.model},result:{status:'success',output_sha256:crypto.createHash('sha256').update(r.content).digest('hex'),metrics:r.metrics}});
    return send(res,200,{task_id:id,status:'completed',model:r.model,output:r.content,metrics:r.metrics});
   }catch(e){await ledger.append({event_id:crypto.randomUUID(),occurred_at:new Date().toISOString(),trace_id:trace,task_id:id,worker:{id:'W3-13.1',scale:'micro'},event_type:'model.invoke.failed',subject:{model_id:model},result:{status:'failed',reason:e.message}});return send(res,502,{task_id:id,status:'failed',error:e.message});}
  }
  if(req.method==='POST'&&u.pathname==='/v1/embeddings'){const b=await body(req);if(!embedModel)return send(res,503,{error:'embedding_model_not_configured',configure:'HF_EMBED_MODEL'});const model=b.model||embedModel,v=await adapter.embed({model,input:b.input});await ledger.append({event_id:crypto.randomUUID(),occurred_at:new Date().toISOString(),trace_id:b.trace_id||crypto.randomUUID(),task_id:crypto.randomUUID(),worker:{id:'W3-13.1',scale:'nano'},event_type:'embedding.completed',subject:{model_id:model},result:{status:'success',count:v.length,dimensions:v[0].length}});return send(res,200,{model,embeddings:v});}
  if(req.method==='POST'&&u.pathname==='/v1/rerank'){
   const b=await body(req);if(!embedModel)return send(res,503,{error:'embedding_model_not_configured',configure:'HF_EMBED_MODEL'});
   if(typeof b.query!=='string'||!b.query.trim()||!Array.isArray(b.documents)||!b.documents.length||b.documents.length>100||!b.documents.every(x=>typeof x==='string'))return send(res,400,{error:'query_and_1_to_100_string_documents_required'});
   const model=b.model||embedModel,v=await adapter.embed({model,input:[b.query,...b.documents]});if(v.length!==b.documents.length+1)return send(res,502,{error:'embedding_count_mismatch'});
   const results=b.documents.map((document,i)=>({index:i,document,relevance_score:cosine(v[0],v[i+1])})).sort((a,c)=>c.relevance_score-a.relevance_score);
   await ledger.append({event_id:crypto.randomUUID(),occurred_at:new Date().toISOString(),trace_id:b.trace_id||crypto.randomUUID(),task_id:crypto.randomUUID(),worker:{id:'W3-13.1',scale:'nano'},event_type:'retrieval.reranked',subject:{model_id:model},result:{status:'success',count:results.length,method:'embedding_cosine_baseline'}});
   return send(res,200,{model,method:'embedding_cosine_baseline',results});
  }
  return send(res,404,{error:'not_found'});
 }catch(e){return send(res,e.status||(e.name==='TypeError'?400:502),{error:e.message||'request_failed'});}});
 return {server,adapter,ledger,listen(port=Number(process.env.HF_ROUTER_PORT||8765)){return new Promise((ok,no)=>{server.once('error',no);server.listen(port,host,()=>{server.removeListener('error',no);ok(server.address());});});},close(){return new Promise(ok=>server.close(()=>ok()));}};
}
module.exports={createRouter,cosine};
