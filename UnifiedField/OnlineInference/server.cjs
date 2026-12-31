'use strict';
const http=require('node:http'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const {createOpenAICompatibleAdapter}=require('../InferenceFabric/hybrid-provider-adapters.cjs');
function equal(a,b){if(typeof a!=='string'||typeof b!=='string'||!a||!b)return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&crypto.timingSafeEqual(x,y)}
function send(r,s,b){r.writeHead(s,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});r.end(JSON.stringify(b))}
function body(req){return new Promise((ok,no)=>{let n=0,a=[];req.on('data',c=>{n+=c.length;if(n>262144){no(Object.assign(Error('request_too_large'),{status:413}));req.destroy()}else a.push(c)});req.on('end',()=>{try{ok(JSON.parse(Buffer.concat(a).toString()||'{}'))}catch{no(Object.assign(Error('invalid_json'),{status:400}))}});req.on('error',no)})}
function createOnlineInferenceServer({env=process.env,fetchImpl=globalThis.fetch,receiptPath=path.join(env.LOCALAPPDATA||env.XDG_STATE_HOME||process.cwd(),'HeavenzFire','online-inference','receipts.ndjson'),now=()=>Date.now()}={}){
 const provider=String(env.HF_ONLINE_PROVIDER||'openai-compatible').toLowerCase(),endpoint=env.HF_ONLINE_PROVIDER_BASE_URL||'',model=env.HF_ONLINE_PROVIDER_MODEL||'',credentialEnv=env.HF_ONLINE_PROVIDER_KEY_ENV||'HF_ONLINE_PROVIDER_API_KEY',token=env.HF_ONLINE_GATEWAY_TOKEN||'',quota=Math.max(0,Math.min(10000,parseInt(env.HF_ONLINE_MAX_REQUESTS||'1',10)||0)),limit=Math.max(1,Math.min(16,parseInt(env.HF_ONLINE_MAX_CONCURRENT||'1',10)||1)),enabled=env.HF_ONLINE_ENABLE_BILLABLE_REQUESTS==='true';
 const invoke=createOpenAICompatibleAdapter({fetchImpl,getEnv:k=>env[k]});let used=0,active=0,receiptFailures=0;
 const ready=()=>Boolean(endpoint&&/^https:\/\//i.test(endpoint)&&model&&token.length>=32&&/^[A-Z_][A-Z0-9_]{0,119}(?:API_KEY|TOKEN)$/.test(credentialEnv)&&env[credentialEnv]);
 const receipt=x=>{fs.mkdirSync(path.dirname(receiptPath),{recursive:true});fs.appendFileSync(receiptPath,JSON.stringify(x)+'\n',{encoding:'utf8',flag:'a'})};
 return http.createServer(async(req,res)=>{
  const started=now(),u=new URL(req.url,'http://127.0.0.1'),auth=()=>equal((req.headers.authorization||'').startsWith('Bearer ')?req.headers.authorization.slice(7):'',token);
  if(req.method==='GET'&&u.pathname==='/health')return send(res,200,{ok:true,service:'heavenzfire-online-inference',provider,provider_configured:ready(),billable_requests_enabled:enabled,request_quota:quota,requests_used:used,active_requests:active,max_concurrent:limit,receipt_write_failures:receiptFailures});
  if(req.method==='GET'&&u.pathname==='/v1/models'){if(!auth())return send(res,401,{error:{code:'unauthorized'}});if(!ready())return send(res,503,{error:{code:'provider_not_configured'}});return send(res,200,{object:'list',data:[{id:model,object:'model',owned_by:provider}]})}
  if(req.method!=='POST'||u.pathname!=='/v1/chat/completions')return send(res,404,{error:{code:'not_found'}});
  if(!auth())return send(res,401,{error:{code:'unauthorized'}});if(!ready())return send(res,503,{error:{code:'provider_not_configured'}});if(!enabled)return send(res,423,{error:{code:'billable_requests_disabled'}});if(used>=quota)return send(res,429,{error:{code:'request_quota_exhausted'}});if(active>=limit)return send(res,429,{error:{code:'concurrency_limit'}});
  let p;try{p=await body(req)}catch(e){return send(res,e.status||400,{error:{code:e.message}})}
  if(!Array.isArray(p.messages)||!p.messages.length||p.messages.length>64)return send(res,400,{error:{code:'messages_required'}});if(p.model&&p.model!==model)return send(res,400,{error:{code:'model_not_allowed'}});
  if(used>=quota)return send(res,429,{error:{code:'request_quota_exhausted'}});if(active>=limit)return send(res,429,{error:{code:'concurrency_limit'}});
  const id=crypto.randomUUID();used++;active++;let result,outcome='failed',errorCode=null;
  try{result=await invoke({endpoint,model,credentialEnv,payload:{messages:p.messages,max_tokens:Math.max(1,Math.min(512,Number(p.max_tokens)||256)),temperature:Number.isFinite(p.temperature)?Math.max(0,Math.min(2,p.temperature)):0.2}});outcome='succeeded';return send(res,200,result)}
  catch(e){errorCode=/^[a-z0-9_]+$/i.test(e.message||'')?e.message:'provider_request_failed';return send(res,502,{error:{code:errorCode,request_id:id}})}
  finally{active--;const finished=now(),text=result?JSON.stringify(result):'',usage=result&&result.usage||{};try{receipt({schema:'heavenzfire.online-inference.receipt.v1',request_id:id,timestamp:new Date(finished).toISOString(),provider,model,outcome,error_code:errorCode,duration_ms:Math.max(0,finished-started),prompt_tokens:Number(usage.prompt_tokens)||0,completion_tokens:Number(usage.completion_tokens)||0,response_sha256:text?crypto.createHash('sha256').update(text).digest('hex'):null})}catch{receiptFailures++}}
 });
}
if(require.main===module){const port=Math.max(1,Math.min(65535,parseInt(process.env.HF_ONLINE_PORT||'11830',10)||11830)),s=createOnlineInferenceServer();s.listen(port,'127.0.0.1',()=>process.stdout.write(JSON.stringify({event:'listening',service:'heavenzfire-online-inference',host:'127.0.0.1',port})+'\n'))}
module.exports={createOnlineInferenceServer};