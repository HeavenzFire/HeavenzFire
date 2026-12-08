'use strict';
const http=require('node:http');
const crypto=require('node:crypto');
const os=require('node:os');
const fs=require('node:fs');
const path=require('node:path');
const HOST='127.0.0.1';
const PORT=Number(process.env.HEAVENZFIRE_MESH_PORT||8081);
if(!Number.isInteger(PORT)||PORT<1||PORT>65535)throw new Error('HEAVENZFIRE_MESH_PORT must be an integer from 1 to 65535');
const RUNTIME=String(process.env.HEAVENZFIRE_MESH_RUNTIME||'http://127.0.0.1:11801').replace(/\/$/,'');
const ALLOWED=new Set(['qwen2.5:0.5b','heavenzfire-runtime:latest','heavenzfire:latest','llama3.2:1b','heavenzfire-qwen-0.5b']);
const BEARER_TOKEN=String(process.env.HEAVENZFIRE_MESH_BEARER_TOKEN||'');
function validBearer(req){const header=String(req.headers.authorization||'');if(!header.startsWith('Bearer ')||!BEARER_TOKEN)return false;const supplied=Buffer.from(header.slice(7));const expected=Buffer.from(BEARER_TOKEN);return supplied.length===expected.length&&crypto.timingSafeEqual(supplied,expected);}
const tasks=new Map();
const JOURNAL_PATH=String(process.env.HEAVENZFIRE_MESH_JOURNAL||'');
function send(res,status,data){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(data));}
function readBody(req){return new Promise((resolve,reject)=>{let raw='',bytes=0;req.on('data',chunk=>{bytes+=chunk.length;if(bytes>8192){reject(Object.assign(new Error('request exceeds 8 KiB'),{status:413}));req.destroy();return;}raw+=chunk.toString('utf8')});req.on('end',()=>{try{resolve(JSON.parse(raw||'{}'))}catch{reject(Object.assign(new Error('invalid JSON'),{status:400}))}});req.on('error',reject)})}
function taskView(t){return {task_id:t.task_id,source_task_id:t.source_task_id||null,type:t.type,status:t.status,created_at:t.created_at,started_at:t.started_at||null,finished_at:t.finished_at||null,result:t.result||null,error:t.error||null}}
function persistTask(task){if(!JOURNAL_PATH)return;fs.mkdirSync(path.dirname(JOURNAL_PATH),{recursive:true});const fd=fs.openSync(JOURNAL_PATH,'a');try{fs.writeSync(fd,JSON.stringify(taskView(task))+'\n');fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
function loadJournal(){if(!JOURNAL_PATH||!fs.existsSync(JOURNAL_PATH))return;const content=fs.readFileSync(JOURNAL_PATH,'utf8');const lines=content.split(/\r?\n/);for(let i=0;i<lines.length;i++){if(!lines[i].trim())continue;let row;try{row=JSON.parse(lines[i])}catch{throw new Error('mesh_journal_corrupt_line_'+(i+1))}if(!row||typeof row.task_id!=='string'||!['queued','running','completed','failed'].includes(row.status))throw new Error('mesh_journal_invalid_record_'+(i+1));tasks.set(row.task_id,Object.assign({},row));}}
loadJournal();
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(req.method==='GET'&&url.pathname==='/health')return send(res,200,{ok:true,service:'heavenzfire-local-mesh-bridge',host:HOST,port:PORT,model_runtime:RUNTIME,queue_size:tasks.size,mode:'loopback bounded queue'});
 if(req.method==='GET'&&url.pathname==='/api/mesh/tasks')return send(res,200,{ok:true,tasks:[...tasks.values()].map(taskView).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,20)}); if(req.method==='GET'&&url.pathname==='/api/mesh/task') {const id=url.searchParams.get('task_id');const t=tasks.get(id);return t?send(res,200,{ok:true,task:taskView(t)}):send(res,404,{ok:false,error:'task_not_found'});}
 if(req.method==='POST'&&url.pathname==='/api/mesh/enqueue'){
  if(!BEARER_TOKEN)return send(res,503,{ok:false,error:'mesh_auth_not_configured'});
  if(!validBearer(req))return send(res,401,{ok:false,error:'unauthorized'});
  let b;try{b=await readBody(req)}catch(e){return send(res,e.status||400,{ok:false,error:e.message})}
  if(!b||typeof b!=='object'||Array.isArray(b))return send(res,400,{ok:false,error:'JSON object required'});
  if(b.client_task_id!==undefined&&(typeof b.client_task_id!=='string'||!b.client_task_id.trim()||b.client_task_id.length>128))return send(res,400,{ok:false,error:'client_task_id must be 1-128 characters'});
  if(b.client_task_id){const prior=[...tasks.values()].find(t=>t.source_task_id===b.client_task_id);if(prior)return send(res,200,{ok:true,duplicate:true,task_id:prior.task_id,source_task_id:prior.source_task_id,status:prior.status});}
  if(tasks.size>=1000){for(const [id,t] of tasks){if(t.status==='completed'||t.status==='failed')tasks.delete(id);if(tasks.size<800)break;}if(tasks.size>=1000)return send(res,503,{ok:false,error:'queue capacity reached'});}
  const id='hfmesh-'+Date.now().toString(36)+'-'+crypto.randomBytes(4).toString('hex');
  const t={task_id:id,source_task_id:b.client_task_id||null,type:b.type,status:'queued',created_at:new Date().toISOString()};tasks.set(id,t);
  try{persistTask(t)}catch(error){tasks.delete(id);return send(res,500,{ok:false,error:'journal_write_failed'})}
  setImmediate(async()=>{t.status='running';t.started_at=new Date().toISOString();try{persistTask(t);
   if(b.type==='hash_task'){
    const p=b.payload||{},input=p.input,rounds=p.rounds===undefined?1:p.rounds;
    if(typeof input!=='string'||input.length>2000||!Number.isInteger(rounds)||rounds<1||rounds>100000)throw Error('invalid hash task bounds');
    let digest=Buffer.from(input,'utf8');for(let i=0;i<rounds;i++)digest=crypto.createHash('sha256').update(digest).digest();
    t.result={algorithm:'iterated-sha256',rounds,digest:digest.toString('hex'),input_bytes:Buffer.byteLength(input)};
   }else if(b.type==='model_task'){
    const p=b.payload||{},prompt=p.prompt,model=p.model||'heavenzfire-qwen-0.5b';
    if(typeof prompt!=='string'||prompt.trim().length<1||prompt.length>3000)throw Error('prompt must contain 1-3000 characters');
    if(!ALLOWED.has(model))throw Error('model is not allowlisted');
    if(os.freemem()<1024*1024*1024)throw Error('model task paused: available RAM below 1 GiB');
    const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),90000);
    try{const r=await fetch(RUNTIME+'/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:'heavenzfire-qwen-0.5b',messages:[{role:'user',content:prompt}],max_tokens:256,temperature:0.1}),signal:ctl.signal});const data=await r.json();if(!r.ok)throw Error('local inference HTTP '+r.status+': '+JSON.stringify(data).slice(0,400));t.result={model:'heavenzfire-qwen-0.5b',provider:'HeavenzFire llama.cpp runtime',response:data.choices&&data.choices[0]&&data.choices[0].message&&data.choices[0].message.content||'',usage:data.usage||null};}finally{clearTimeout(timer)}
   }else throw Error('unsupported task type');
   t.status='completed';
  }catch(e){t.status='failed';t.error=String(e.message||e)}finally{t.finished_at=new Date().toISOString();try{persistTask(t)}catch(error){t.status='failed';t.error='journal_write_failed'}}});
  return send(res,202,{ok:true,task_id:id,status:'queued'});
 }
 return send(res,404,{ok:false,error:'not_found'});
});
server.listen(PORT,HOST,()=>console.log(JSON.stringify({event:'ready',service:'heavenzfire-local-mesh-bridge',host:HOST,port:PORT,runtime:RUNTIME})));
server.on('error',e=>{console.error('mesh bridge error: '+e.message);process.exitCode=1});