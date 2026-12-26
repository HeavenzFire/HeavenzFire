'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const LOOPBACK=new Set(['127.0.0.1','localhost','::1','[::1]']);
const DEFAULT_SERVICES=[
{id:'ollama',url:process.env.HF_CANOPY_OLLAMA_URL||'http://127.0.0.1:11434/api/tags'},
{id:'peerlink',url:process.env.HF_CANOPY_PEERLINK_URL||'http://127.0.0.1:18990/health'},
{id:'orchestrator',url:process.env.HF_CANOPY_ORCHESTRATOR_URL||'http://127.0.0.1:18797/health'},
{id:'rootkeeper',url:process.env.HF_CANOPY_ROOTKEEPER_URL||'http://127.0.0.1:18993/health'},
{id:'guardian',url:process.env.HF_CANOPY_GUARDIAN_URL||'http://127.0.0.1:18994/health'}];
function validateTarget(t){if(!t||typeof t.id!=='string'||!/^[a-z][a-z0-9-]{1,40}$/.test(t.id))throw Error('invalid_service_id');const u=new URL(t.url);if(u.protocol!=='http:'||!LOOPBACK.has(u.hostname.toLowerCase())||u.username||u.password||u.search||u.hash)throw Error('service_target_must_be_plain_http_loopback_without_credentials');return{id:t.id,url:u.toString()};}
function eventHash(e){const b={sequence:e.sequence,at:e.at,service:e.service,state:e.state,statusCode:e.statusCode,latencyMs:e.latencyMs,errorCode:e.errorCode,previousHash:e.previousHash};return crypto.createHash('sha256').update(JSON.stringify(b)).digest('hex');}
function verifyLedger(file){
 const zero='0'.repeat(64);
 if(typeof file!=='string'||!file.trim())return{valid:false,entries:0,line:0,reason:'invalid_path'};
 if(!fs.existsSync(file))return{valid:true,entries:0,head:zero,missing:true};
 let raw;try{raw=fs.readFileSync(file,'utf8');}catch{return{valid:false,entries:0,line:0,reason:'read_error'};}
 if(raw.length===0)return{valid:true,entries:0,head:zero,empty:true};
 const lines=raw.split(/\r?\n/);if(lines[lines.length-1]==='')lines.pop();
 let prev=zero;
 const allowed=new Set(['sequence','at','service','state','statusCode','latencyMs','errorCode','previousHash','hash']);
 for(let i=0;i<lines.length;i++){
  let e;try{e=JSON.parse(lines[i]);}catch{return{valid:false,entries:i,line:i+1,reason:'invalid_json'};}
  if(!e||typeof e!=='object'||Array.isArray(e))return{valid:false,entries:i,line:i+1,reason:'invalid_entry'};
  if(Object.keys(e).some(k=>!allowed.has(k))||Object.keys(e).length!==allowed.size)return{valid:false,entries:i,line:i+1,reason:'invalid_fields'};
  if(!Number.isSafeInteger(e.sequence)||e.sequence!==i+1||e.previousHash!==prev)return{valid:false,entries:i,line:i+1,reason:'sequence_or_link_mismatch'};
  if(typeof e.at!=='string'||Number.isNaN(Date.parse(e.at))||typeof e.service!=='string'||!/^[a-z][a-z0-9-]{1,40}$/.test(e.service)||!['UP','DOWN','DEGRADED'].includes(e.state))return{valid:false,entries:i,line:i+1,reason:'invalid_entry'};
  if(!(e.statusCode===null||(Number.isInteger(e.statusCode)&&e.statusCode>=100&&e.statusCode<=599))||!Number.isSafeInteger(e.latencyMs)||e.latencyMs<0||!(e.errorCode===null||typeof e.errorCode==='string')||typeof e.hash!=='string'||!/^[a-f0-9]{64}$/.test(e.hash)||typeof e.previousHash!=='string'||!/^[a-f0-9]{64}$/.test(e.previousHash))return{valid:false,entries:i,line:i+1,reason:'invalid_entry'};
  let calculated;try{calculated=eventHash(e);}catch{return{valid:false,entries:i,line:i+1,reason:'invalid_entry'};}
  if(calculated!==e.hash)return{valid:false,entries:i,line:i+1,reason:'hash_chain_mismatch'};
  prev=e.hash;
  if(lines[i]==='')return{valid:false,entries:i,line:i+1,reason:'empty_line'};
 }
 return{valid:true,entries:lines.length,head:prev};
}
function defaultStateDir(){return path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'.local','share'),'HeavenzFire','Canopy');}
function createCanopySupervisor(o={}){const host=o.host||'127.0.0.1';if(!LOOPBACK.has(host))throw Error('canopy_api_must_bind_loopback');const port=Number(o.port??18992);if(!Number.isInteger(port)||port<0||port>65535)throw Error('invalid_canopy_port');const intervalMs=Math.max(5000,Math.min(Number(o.intervalMs||15000),300000)),timeoutMs=Math.max(500,Math.min(Number(o.timeoutMs||2500),15000)),services=(o.services||DEFAULT_SERVICES).map(validateTarget);if(new Set(services.map(x=>x.id)).size!==services.length)throw Error('duplicate_service_id');const stateDir=path.resolve(o.stateDir||process.env.HF_CANOPY_STATE_DIR||defaultStateDir()),ledgerPath=path.join(stateDir,'canopy-events.jsonl'),fetchImpl=o.fetchImpl||globalThis.fetch,now=o.now||(()=>new Date());let server=null,timer=null,busy=false,snapshot={checkedAt:null,services:[]},ledger=verifyLedger(ledgerPath);if(!ledger.valid)throw Error('canopy_ledger_integrity_failure_line_'+ledger.line);
function append(result){fs.mkdirSync(stateDir,{recursive:true});const b={sequence:ledger.entries+1,at:now().toISOString(),service:result.service,state:result.state,statusCode:result.statusCode,latencyMs:result.latencyMs,errorCode:result.errorCode,previousHash:ledger.head},e={...b,hash:eventHash(b)},fd=fs.openSync(ledgerPath,'a',0o600);try{fs.writeSync(fd,JSON.stringify(e)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}ledger={valid:true,entries:e.sequence,head:e.hash};}
async function probe(t){const started=Date.now(),c=new AbortController(),timer=setTimeout(()=>c.abort(),timeoutMs);try{const r=await fetchImpl(t.url,{method:'GET',redirect:'error',signal:c.signal,headers:{accept:'application/json'}});let state=r.status>=200&&r.status<300?'UP':'DOWN';if(state==='UP'&&r.headers.get('content-type')?.includes('application/json')){try{const body=await r.json();if(body&&(body.ok===false||body.healthy===false||body.ledgerValid===false||body.manifestValid===false))state='DEGRADED';}catch{state='DEGRADED';}}return{service:t.id,state,statusCode:r.status,latencyMs:Date.now()-started,errorCode:null};}catch(e){return{service:t.id,state:'DOWN',statusCode:null,latencyMs:Date.now()-started,errorCode:e.name==='AbortError'?'timeout':(e.cause?.code||e.code||'probe_failed')};}finally{clearTimeout(timer);}}
async function runOnce(){if(busy)return snapshot;busy=true;try{const results=await Promise.all(services.map(probe));for(const r of results)append(r);snapshot={checkedAt:now().toISOString(),services:results,healthy:results.every(x=>x.state==='UP'),ledger:{valid:ledger.valid,entries:ledger.entries,head:ledger.head}};return snapshot;}finally{busy=false;}}
function send(res,status,body){const data=JSON.stringify(body);res.writeHead(status,{'content-type':'application/json; charset=utf-8','content-length':Buffer.byteLength(data),'cache-control':'no-store','x-content-type-options':'nosniff'});res.end(data);}
function createServer(){return http.createServer((req,res)=>{const u=new URL(req.url,'http://127.0.0.1');if(req.method!=='GET')return send(res,405,{ok:false,error:'read_only'});if(u.pathname==='/health')return send(res,200,{ok:true,service:'canopy-supervisor',mode:'read-only-local-monitor',healthy:snapshot.healthy??false,checkedAt:snapshot.checkedAt,ledgerValid:ledger.valid});if(u.pathname==='/snapshot')return send(res,200,snapshot);return send(res,404,{ok:false,error:'not_found'});});}
async function start(){if(server)return server.address();server=createServer();await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});await runOnce();timer=setInterval(()=>{runOnce().catch(()=>{});},intervalMs);timer.unref?.();return server.address();}
async function stop(){if(timer)clearInterval(timer);timer=null;if(server){const s=server;server=null;await new Promise((resolve,reject)=>s.close(e=>e?reject(e):resolve()));}}
return{runOnce,start,stop,getSnapshot:()=>structuredClone(snapshot),getLedgerStatus:()=>({...ledger}),ledgerPath};}
module.exports={createCanopySupervisor,validateTarget,verifyLedger,eventHash,DEFAULT_SERVICES};
if(require.main===module){const s=createCanopySupervisor({intervalMs:Number(process.env.HF_CANOPY_INTERVAL_MS||15000),port:Number(process.env.HF_CANOPY_PORT||18992)});if(process.argv.includes('--serve')){s.start().then(a=>process.stdout.write(JSON.stringify({service:'canopy-supervisor',address:a,ledgerPath:s.ledgerPath})+'\n')).catch(e=>{process.stderr.write(String(e.message||e)+'\n');process.exitCode=1;});const stop=()=>s.stop().finally(()=>process.exit(0));process.on('SIGINT',stop);process.on('SIGTERM',stop);}else{s.runOnce().then(x=>process.stdout.write(JSON.stringify(x,null,2)+'\n')).catch(e=>{process.stderr.write(String(e.message||e)+'\n');process.exitCode=1;});}}