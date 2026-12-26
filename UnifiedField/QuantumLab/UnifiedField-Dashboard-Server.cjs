'use strict';
const http=require('http'),fs=require('fs'),path=require('path'),cp=require('child_process'),crypto=require('crypto'),vm=require('node:vm');
const HOST='127.0.0.1',PORT=Number(process.env.HF_DASHBOARD_PORT||8800);
const WORKER_MODEL_ALLOWLIST=Object.freeze(['heavenzfire-qwen-0.5b']);
const {publishWorkerResultsToJournal}=require('./uf-model-worker-journal-publisher.cjs');
const fabricRuntime=require('./fabric-runtime.cjs');
const {OfflineTaskJournal}=require('./uf-bridge-journal.cjs');
const {createBlueprint,validateBlueprint,buildEvaluationMatrix,REQUIRED_ADVERSARIAL_PROFILES}=require('./worker-forge.cjs');
const {latestWorkerResults}=require('./worker-result-store.cjs');
const {draftWorkerBlueprint}=require('./worker-forge-drafter.cjs');
const {runAdversarialSmokeSuite}=require('./worker-forge-adversarial.cjs');
const {createWorkerRegistry}=require('./worker-registry.cjs');
const {createWorkerLeaseRegistry}=require('../LocalOrchestrator/worker-lease-registry.cjs');
const {remediateBlueprint}=require('./worker-forge-remediation.cjs');
const {classifyWorkerHealth}=require('./uf-dashboard-health.cjs');
const {inspectAzrael}=require('./public-interest-resilience/azrael-integration.cjs');
const {ROLES,LOKI_PROFILE,ROLE_OUTPUT_CONTRACTS}=require('./sixteen-role-orchestrator.cjs');
const {deriveNextMeshTransition}=require('./inbox-lifecycle.cjs');
const {overviewEndpoints,buildTargets}=require('./service-manifest.cjs');
const FORGE_AXES={
 task_type:['build','review'],
 risk_class:['LOW','MEDIUM','HIGH'],
 evidence_quality:['verified','partial'],
 tool_scope:['read_only','scoped_write'],
 adversarial_profile:REQUIRED_ADVERSARIAL_PROFILES.slice(),
 failure_mode:['timeout','invalid_output','dependency_failure']
};
const ROOT=path.join(process.env.USERPROFILE,'HeavenzFire');
const DASH=path.join(ROOT,'UnifiedField','QuantumLab','UnifiedField-Dashboard.html');
const BUILD_MODEL=path.join(ROOT,'UnifiedField','QuantumLab','UnifiedField-BuildModel.json');
const TASKDIR=path.join(ROOT,'144A','tasks');
const BUILD_JOURNAL=new OfflineTaskJournal(path.join(ROOT,'UnifiedField','QuantumLab','data','bridge-tasks.jsonl'));
const APPROVAL_LEDGER=String(process.env.HF_APPROVAL_LEDGER_PATH||path.join(ROOT,'UnifiedField','QuantumLab','data','approved-task-dispatches.jsonl'));
const TASK_INBOX_URL=String(process.env.HF_TASK_INBOX_URL||'http://127.0.0.1:18796').replace(/\/$/,'');
const MESH_BRIDGE_URL=String(process.env.HF_MESH_BRIDGE_URL||'http://127.0.0.1:8081').replace(/\/$/,'');
const MESH_BEARER_TOKEN=String(process.env.HEAVENZFIRE_MESH_BEARER_TOKEN||'');
function meshAuthHeaders(){if(!MESH_BEARER_TOKEN)throw new Error('mesh_bridge_auth_not_configured');return {'Content-Type':'application/json',authorization:'Bearer '+MESH_BEARER_TOKEN};}
const BUILD_TARGETS=Object.freeze(['UnifiedField-Dashboard-Server.cjs','UnifiedField-Dashboard.html','heavenzfire-mesh-bridge.cjs','uf-local-worker.cjs','uf-bridge-journal.cjs','worker-forge.cjs','worker-forge-drafter.cjs','worker-forge-adversarial.cjs','worker-forge-remediation.cjs','worker-registry.cjs','worker-result-store.cjs','uf-model-worker-journal-publisher.cjs','UnifiedField-Dashboard.test.cjs','HeavenzFire-DigitalBrain-Server.cjs','HeavenzFire-DigitalBrain.html','embodied-avatar.integration.test.cjs','../AvatarBody/avatar-body-server.cjs','../AvatarBody/avatar-body.cjs','../AvatarBody/avatar-body.test.cjs','heavenzfire-ai-gateway.test.cjs','uf-local-worker.test.cjs','uf-bridge-journal.test.cjs','worker-forge.test.cjs','worker-forge-drafter.test.cjs','worker-forge-adversarial.test.cjs','worker-forge-remediation.test.cjs','worker-registry.test.cjs','worker-result-store.test.cjs','uf-model-worker-journal-publisher.test.cjs']);
const GUARDIAN=path.join(ROOT,'144A','guardian-state.json');
const LOCALAI=path.join(ROOT,'UnifiedField','QuantumLab','LocalAI');
const workerRegistry=createWorkerRegistry(path.join(LOCALAI,'worker-registry.json'));
const workerLeaseRegistry=createWorkerLeaseRegistry({eventLogPath:path.resolve(__dirname,'..','LocalOrchestrator','data','worker-leases.jsonl')});
const WORKER_SCRIPT=path.join(ROOT,'UnifiedField','QuantumLab','Invoke-LocalModelWorkerBatch.ps1');
let workerRun={running:false,pid:null,startedAt:null,finishedAt:null,exitCode:null,error:null};
let forgeEvaluationRun={running:false,startedAt:null,finishedAt:null,error:null,result:null,artifact_file:null};
let forgeDraftRunning=false;
function modelWorkloadBusy(){return workerRun.running||forgeEvaluationRun.running||forgeDraftRunning;}
function modelWorkloadAdmission(){return require('node:os').freemem()>=1024*1024*1024;}
const endpoints=overviewEndpoints;
async function probe(e){
 const start=Date.now();
 try{
  const r=await fetch(e.url,{signal:AbortSignal.timeout(1700),headers:{'Accept':'application/json'}});
  let data=null;try{data=await r.json()}catch{}
  let ok=r.ok;
  if(e.id==='ollama')ok=r.ok&&Array.isArray(data&&data.models);
  if(e.id==='discovery')ok=r.ok&&data&&data.ok===true;
  const state=e.id==='worker'?classifyWorkerHealth(r.ok,r.status,data):(!ok?('HTTP '+r.status):'healthy');
  return {id:e.id,name:e.name,url:e.url,requirement:e.requirement||'optional',domain:e.domain||'service',state,latencyMs:Date.now()-start,data};
 }catch(err){return {id:e.id,name:e.name,url:e.url,requirement:e.requirement||'optional',domain:e.domain||'service',state:'unreachable',latencyMs:Date.now()-start,error:String(err.message||err)}}
}
function readJson(p){try{return JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))}catch{return null}}
function readApprovalLedger(){if(!fs.existsSync(APPROVAL_LEDGER))return [];return fs.readFileSync(APPROVAL_LEDGER,'utf8').split(/\r?\n/).filter(Boolean).map((line,i)=>{try{return JSON.parse(line)}catch{throw new Error('approval_ledger_corrupt_line_'+(i+1))}})}
function appendApprovalLedger(event){fs.mkdirSync(path.dirname(APPROVAL_LEDGER),{recursive:true});const fd=fs.openSync(APPROVAL_LEDGER,'a');try{fs.writeSync(fd,JSON.stringify(event)+'\n');fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
async function transitionInboxTask(taskId,transition){
 const response=await fetch(TASK_INBOX_URL+'/api/tasks/'+encodeURIComponent(taskId)+'/transition',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(transition),signal:AbortSignal.timeout(2000)});
 let data={};try{data=await response.json()}catch{}
 if(!response.ok||!data.ok||!data.taskRecord)throw Error(data.detail||data.error||'task_inbox_transition_failed');
 return data.taskRecord;
}
async function reconcileInboxTaskRecord(task,meshTask,dispatch){
 let current=task,transitions=0;
 while(transitions<3){const transition=deriveNextMeshTransition(current,meshTask,dispatch);if(!transition)break;current=await transitionInboxTask(current.taskId,transition);transitions++;}
 return {taskRecord:current,transitions};
}
async function fetchMeshTask(taskId){
 if(typeof taskId!=='string'||!taskId)return null;
 try{const r=await fetch(MESH_BRIDGE_URL+'/api/mesh/task?task_id='+encodeURIComponent(taskId),{signal:AbortSignal.timeout(1500)});if(!r.ok)return null;const data=await r.json();return data&&data.ok?data.task:null}catch{return null}
}
function allowedDashboardOrigin(origin){if(!origin)return true;return origin==='http://127.0.0.1:'+PORT||origin==='http://localhost:'+PORT;}
function compressionStatus(){
 const root=path.join(ROOT,'UnifiedField','QuantumLab','CompressionArtifacts');
 const manifestPath=path.join(root,'benchmark.json.hfqloss.manifest.json');
 const manifest=readJson(manifestPath);
 const actualPath=path.join(root,'benchmark.json.hfqloss');
 let actualContainerBytes=null;try{actualContainerBytes=fs.statSync(actualPath).size}catch{}
 return {ok:!!(manifest&&manifest.ok&&manifest.round_trip_exact&&manifest.verified_from_disk&&actualContainerBytes===manifest.container_bytes),codec:manifest&&manifest.codec||'HFQLOSS1',mode:manifest&&manifest.mode||'lossless',source_bytes:manifest&&manifest.original_bytes||null,container_bytes:actualContainerBytes,reduction_percent:manifest&&manifest.reduction_percent||null,round_trip_exact:!!(manifest&&manifest.round_trip_exact),verified_from_disk:!!(manifest&&manifest.verified_from_disk),source_sha256:manifest&&manifest.original_sha256||null,manifest:manifestPath};
}
function compressionResearchStatus(){
 const lab=path.join(process.env.USERPROFILE,'heavenzfire-capsule-v02','gyroid-compression-lab');
 const inspect=path.join(lab,'HeavenzFire-LLM-Inspection-20261015-234726');
 const files=[['SRAC syntropic loop',path.join(inspect,'srac-engine.js')],['Gyroid/toroid tensor sweep',path.join(lab,'tensor_gyroid_toroid.py')],['Toroid/gyroid sweep',path.join(lab,'toroid_gyroid_sweep.py')],['Predictive structure validation',path.join(lab,'field-validation','predictive-structure-test-02.json')],['Lossless sweep',path.join(lab,'compression_sweep.py')],['Fair codec benchmark',path.join(lab,'fair_benchmark.py')],['Lossy reconstruction v08',path.join(lab,'reconstruct_v08_99pct.py')]];
 const components=files.map(([name,p])=>{try{const s=fs.statSync(p);return {name,path:p,exists:true,bytes:s.size,modified:s.mtime.toISOString()}}catch{return {name,path:p,exists:false,bytes:0,modified:null}}});
 const artifacts=[];try{for(const f of fs.readdirSync(lab)){if(/\.(hfq|hfq2|hfq3|hf13|hftopo|zdict|f64|bin)$/i.test(f)){try{const s=fs.statSync(path.join(lab,f));artifacts.push({name:f,bytes:s.size})}catch{}}}}catch{}
 const v=readJson(path.join(lab,'field-validation','predictive-structure-test-02.json'));
 return {ok:components.some(x=>x.name==='SRAC syntropic loop'&&x.exists),lab,components,artifact_count:artifacts.length,artifacts:artifacts.sort((a,b)=>a.bytes-b.bytes).slice(0,30),predictive_validation:v?{held_out_model_rmse:v.HeldOutModelRMSE,held_out_null_rmse:v.HeldOutNullRMSE,improvement_percent:v.ImprovementPercent,physical_field_verified:v.PhysicalFieldVerified,source_hash_unchanged:v.OriginalHashUnchanged}:null,interpretation:'Research inventory only. Predictive-model evidence is not proof of general-purpose compression or physical-field verification.'};
}
function buildTargetStatus(){
 return BUILD_TARGETS.map(name=>{const file=path.join(ROOT,'UnifiedField','QuantumLab',name);try{const st=fs.lstatSync(file);return {name,exists:st.isFile()&&!st.isSymbolicLink(),bytes:st.size,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}}catch{return {name,exists:false,bytes:0,sha256:null}}});
}
function buildTestTargets(name){
 if(['HeavenzFire-DigitalBrain-Server.cjs','HeavenzFire-DigitalBrain.html'].includes(name))return ['embodied-avatar.integration.test.cjs'];
 if(name.startsWith('../AvatarBody/'))return ['../AvatarBody/avatar-body.test.cjs','embodied-avatar.integration.test.cjs'];
 if(['UnifiedField-Dashboard-Server.cjs','UnifiedField-Dashboard.html','UnifiedField-Dashboard.test.cjs'].includes(name))return ['UnifiedField-Dashboard.test.cjs','heavenzfire-ai-gateway.test.cjs'];
 if(name==='heavenzfire-mesh-bridge.cjs')return ['Test-HeavenzFireMeshAdversarial.ps1'];
 if(['uf-local-worker.cjs','uf-local-worker.test.cjs'].includes(name))return ['uf-local-worker.test.cjs','uf-bridge-journal.test.cjs'];
 if(['uf-bridge-journal.cjs','uf-bridge-journal.test.cjs'].includes(name))return ['uf-bridge-journal.test.cjs','uf-local-worker.test.cjs'];
 if(name.startsWith('worker-forge')||name==='worker-registry.cjs'||name==='worker-registry.test.cjs')return ['worker-forge.test.cjs','worker-forge-drafter.test.cjs','worker-forge-adversarial.test.cjs','worker-forge-remediation.test.cjs','worker-registry.test.cjs'];
 if(name.startsWith('uf-model-worker-journal-publisher'))return ['uf-model-worker-journal-publisher.test.cjs','uf-bridge-journal.test.cjs'];
 return ['worker-result-store.test.cjs'];
}
function validateBuildContent(name,content){
 if(typeof content!=='string'||Buffer.byteLength(content,'utf8')>262144)throw Error('content must be text no larger than 256 KiB');
 if(name.endsWith('.json'))JSON.parse(content);
 if(name.endsWith('.cjs')||name.endsWith('.js'))new vm.Script(content,{filename:name});
 if(name.endsWith('.html')){const matches=[...content.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];for(const m of matches){if(m[1].trim())new vm.Script(m[1],{filename:name+' inline script'});}}
 if(name==='UnifiedField-Dashboard-Server.cjs'&&!content.includes("server.listen(PORT,HOST"))throw Error('dashboard must retain its existing loopback listener');
 if(name==='heavenzfire-mesh-bridge.cjs'&&!content.includes("server.listen(PORT,HOST"))throw Error('mesh bridge must retain its existing loopback listener');
}
function applyScopedBuild(body){
 if(!body||typeof body!=='object'||Array.isArray(body))throw Error('JSON object required');
 const name=body.file;
 if(typeof name!=='string'||!BUILD_TARGETS.includes(name))throw Error('file_not_allowlisted');
 if(body.approved!==true)throw Error('explicit_approval_required');
 if(typeof body.expected_sha256!=='string'||!/^[a-f0-9]{64}$/.test(body.expected_sha256))throw Error('expected_sha256_required');
 if(typeof body.content!=='string')throw Error('content_required');
 const file=path.join(ROOT,'UnifiedField','QuantumLab',name),st=fs.lstatSync(file);
 if(!st.isFile()||st.isSymbolicLink()||st.size>1048576)throw Error('target_not_regular_or_exceeds_1MiB');
 const before=fs.readFileSync(file),currentHash=crypto.createHash('sha256').update(before).digest('hex');
 if(currentHash!==body.expected_sha256)return {ok:false,conflict:true,error:'source_changed_since_review',file,current_sha256:currentHash};
 validateBuildContent(name,body.content);
 const afterHash=crypto.createHash('sha256').update(body.content,'utf8').digest('hex');
 if(afterHash===currentHash)return {ok:true,unchanged:true,file,sha256:currentHash,message:'No changes needed'};
 const taskId='hfbuild-'+Date.now().toString(36)+'-'+crypto.randomBytes(4).toString('hex');
 const idempotency=crypto.createHash('sha256').update([name,currentHash,afterHash].join('|')).digest('hex');
 const task={task_id:taskId,objective:'Apply explicitly approved, hash-pinned patch to existing '+name+' and run fixed local regression tests.',risk_class:'MEDIUM',idempotency_key:idempotency,scope:[name],dependencies:[],evidence_refs:[currentHash,afterHash],target_commit_sha:null};
 const prior=BUILD_JOURNAL.inspect().tasks.find(t=>t.idempotency_key===idempotency);
 if(prior&&prior.status!=='FAILED'&&prior.status!=='CONFLICT')return {ok:false,duplicate:true,error:'patch_task_already_journaled',task:prior};
 if(prior)task.idempotency_key=crypto.createHash('sha256').update(idempotency+'|retry|'+Date.now()).digest('hex');
 const enqueued=BUILD_JOURNAL.enqueue(task);
 if(enqueued.duplicate)return {ok:false,duplicate:true,error:'patch_task_already_journaled',task:enqueued.task};
 BUILD_JOURNAL.setState(taskId,'RUNNING',{attempts:1});
 const backup=file+'.bak-build-'+new Date().toISOString().replace(/[:.]/g,'-'),temporary=file+'.tmp-build-'+process.pid;
 try{
  fs.copyFileSync(file,backup);
  fs.writeFileSync(temporary,body.content,{encoding:'utf8',flag:'wx'});
  validateBuildContent(name,fs.readFileSync(temporary,'utf8'));
  fs.copyFileSync(temporary,file);fs.unlinkSync(temporary);
  const tests=buildTestTargets(name);let testResult;
  if(tests[0]==='Test-HeavenzFireMeshAdversarial.ps1'){
   const ps=path.join(ROOT,'UnifiedField','QuantumLab',tests[0]),powershell=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
   const run=cp.spawnSync(powershell,['-NoLogo','-NoProfile','-File',ps],{cwd:path.dirname(ps),encoding:'utf8',timeout:45000,windowsHide:true});
   testResult={command:'fixed mesh adversarial test',exitCode:run.status,stdout:String(run.stdout||'').slice(-6000),stderr:String(run.stderr||'').slice(-3000)};
  }else{
   const args=['--test',...tests.map(t=>path.join(ROOT,'UnifiedField','QuantumLab',t))];
   const run=cp.spawnSync(process.execPath,args,{cwd:path.join(ROOT,'UnifiedField','QuantumLab'),encoding:'utf8',timeout:60000,windowsHide:true,maxBuffer:2*1024*1024});
   testResult={command:'node fixed regression suite',exitCode:run.status,stdout:String(run.stdout||'').slice(-10000),stderr:String(run.stderr||'').slice(-5000)};
  }
  if(testResult.exitCode!==0){fs.copyFileSync(backup,file);BUILD_JOURNAL.setState(taskId,'FAILED',{attempts:1,last_error:'regression_failed_rollback_applied'});return {ok:false,rolled_back:true,file,task_id:taskId,backup:path.basename(backup),sha256_restored:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),tests:testResult};}
  BUILD_JOURNAL.setState(taskId,'DONE',{attempts:1});
  return {ok:true,file,task_id:taskId,backup:path.basename(backup),before_sha256:currentHash,after_sha256:afterHash,tests:testResult};
 }catch(err){
  try{if(fs.existsSync(backup))fs.copyFileSync(backup,file)}catch{}
  try{if(fs.existsSync(temporary))fs.unlinkSync(temporary)}catch{}
  try{BUILD_JOURNAL.setState(taskId,'FAILED',{attempts:1,last_error:String(err.message||err).slice(0,300)})}catch{}
  throw err;
 }
}
function tasks(){
 try{return fs.readdirSync(TASKDIR).filter(n=>/^HF-.*\.json$/i.test(n)).map(n=>readJson(path.join(TASKDIR,n))).filter(Boolean).map(t=>({id:t.id,title:t.title,goal:t.goal,status:t.status,updated:t.updated||t.created||null,leadAgentName:t.leadAgentName})).sort((a,b)=>String(b.updated||'').localeCompare(String(a.updated||''))).slice(0,8)}catch{return []}
}
const server=http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Cache-Control','no-store');
 if(req.method==='POST'&&req.url==='/api/forge/validate'){
  const origin=req.headers.origin||'';
  if(origin&&origin!=='http://127.0.0.1:8800'&&origin!=='http://localhost:8800'){res.writeHead(403,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Cross-origin request denied'}));}
  let raw='';
  try{
   for await(const chunk of req){raw+=chunk.toString('utf8');if(Buffer.byteLength(raw)>32768){res.writeHead(413,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Blueprint body exceeds 32 KiB'}));}}
   const body=JSON.parse(raw||'{}');
   const validation=validateBlueprint(body.blueprint);
   const built=validation.ok?createBlueprint(body.blueprint):null;
   res.writeHead(200,{'Content-Type':'application/json'});
   return res.end(JSON.stringify({ok:true,valid:validation.ok,errors:validation.errors,blueprint_hash:built&&built.blueprint_hash}));
  }catch(err){
   res.writeHead(400,{'Content-Type':'application/json'});
   return res.end(JSON.stringify({ok:false,error:String(err.message||err)}));
  }
 }
 if(req.method==='POST'&&req.url==='/api/forge/draft'){
  const origin=req.headers.origin||'';
  if(origin&&origin!=='http://127.0.0.1:8800'&&origin!=='http://localhost:8800'){res.writeHead(403,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Cross-origin request denied'}));}
  if(modelWorkloadBusy()){res.writeHead(409,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'another local model workload is active'}));}
  if(!modelWorkloadAdmission()){res.writeHead(503,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'model drafting paused: available RAM is below 1 GiB'}));}
  forgeDraftRunning=true;
  let raw='';
  try{
   for await(const chunk of req){raw+=chunk.toString('utf8');if(Buffer.byteLength(raw)>4096){res.writeHead(413,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Blueprint draft request exceeds 4 KiB'}));}}
   const body=JSON.parse(raw||'{}');
   if(!modelWorkloadAdmission()){res.writeHead(503,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'model drafting paused: available RAM is below 1 GiB'}));}
   const result=await draftWorkerBlueprint({model:body.model,role:body.role,objective:body.objective},{axes:FORGE_AXES});
   res.writeHead(result.ok?200:502,{'Content-Type':'application/json'});
   return res.end(JSON.stringify(result));
  }catch(err){
   res.writeHead(400,{'Content-Type':'application/json'});
   return res.end(JSON.stringify({ok:false,error:String(err.message||err)}));
  }finally{forgeDraftRunning=false;}
 }
 if(req.method==='GET'&&req.url==='/api/forge/registry'){
  try{res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:true,...workerRegistry.list()}));}
  catch(err){res.writeHead(500,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:String(err.message||err)}));}
 }
 if(req.method==='POST'&&req.url==='/api/forge/register'){
  const origin=req.headers.origin||'';
  if(origin&&origin!=='http://127.0.0.1:8800'&&origin!=='http://localhost:8800'){res.writeHead(403,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Cross-origin request denied'}));}
  let raw='';
  try{
   for await(const chunk of req){raw+=chunk.toString('utf8');if(Buffer.byteLength(raw)>32768){res.writeHead(413,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Registry request exceeds 32 KiB'}));}}
   const body=JSON.parse(raw||'{}');
   const result=workerRegistry.register(body.blueprint,body.source||'manual');
   res.writeHead(result.ok?200:400,{'Content-Type':'application/json'});
   return res.end(JSON.stringify(result));
  }catch(err){
   res.writeHead(400,{'Content-Type':'application/json'});
   return res.end(JSON.stringify({ok:false,error:String(err.message||err)}));
  }
 }
 if(req.method==='POST'&&req.url==='/api/forge/remediate'){
  const origin=req.headers.origin||'';
  if(origin&&origin!=='http://127.0.0.1:8800'&&origin!=='http://localhost:8800'){res.writeHead(403,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Cross-origin request denied'}));}
  let raw='';
  try{
   for await(const chunk of req){raw+=chunk.toString('utf8');if(Buffer.byteLength(raw)>32768){res.writeHead(413,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Remediation request exceeds 32 KiB'}));}}
   const body=JSON.parse(raw||'{}');
   const file=body.artifact_file;
   if(typeof file!=='string'||!file||file!==path.basename(file)||!file.startsWith('worker-forge-eval-')||!file.endsWith('.json')){
    res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'artifact_file must name a local Worker Forge evaluation artifact'}));
   }
   const artifactPath=path.join(LOCALAI,file);
   if(!fs.existsSync(artifactPath)){res.writeHead(404,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'artifact_not_found'}));}
   let artifact;
   try{artifact=JSON.parse(fs.readFileSync(artifactPath,'utf8').replace(/^\uFEFF/,''));}
   catch{res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'artifact_json_invalid'}));}
   const current=workerRegistry.list().workers.find(worker=>worker.blueprint_hash===artifact.blueprint_hash);
   if(!current){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'source_worker_not_registered'}));}
   const result=remediateBlueprint(body.blueprint,artifact,file);
   if(!result.ok){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify(result));}
   if(current.blueprint_hash!==result.source_blueprint_hash){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'registered_blueprint_hash_mismatch'}));}
   const registered=workerRegistry.register(result.blueprint,'remediation',{parent_blueprint_hash:result.source_blueprint_hash,remediation:result.report});
   if(!registered.ok){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify(registered));}
   res.writeHead(200,{'Content-Type':'application/json'});
   return res.end(JSON.stringify({...result,registered:true,duplicate:registered.duplicate,worker:registered.worker}));
  }catch(err){
   res.writeHead(400,{'Content-Type':'application/json'});
   return res.end(JSON.stringify({ok:false,error:String(err.message||err)}));
  }
 }
 if(req.method==='POST'&&req.url==='/api/forge/attach-artifact'){
  const origin=req.headers.origin||'';
  if(origin&&origin!=='http://127.0.0.1:8800'&&origin!=='http://localhost:8800'){res.writeHead(403,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Cross-origin request denied'}));}
  let raw='';
  try{
   for await(const chunk of req){raw+=chunk.toString('utf8');if(Buffer.byteLength(raw)>4096){res.writeHead(413,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Artifact reference request exceeds 4 KiB'}));}}
   const body=JSON.parse(raw||'{}');
   const file=body.artifact_file;
   if(typeof file!=='string'||!file||file!==path.basename(file)||!file.startsWith('worker-forge-eval-')||!file.endsWith('.json')){
    res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'artifact_file must name a local Worker Forge evaluation artifact'}));
   }
   const artifactPath=path.join(LOCALAI,file);
   if(!fs.existsSync(artifactPath)){res.writeHead(404,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'artifact_not_found'}));}
   let artifact;
   try{artifact=JSON.parse(fs.readFileSync(artifactPath,'utf8').replace(/^\uFEFF/,''));}
   catch{res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'artifact_json_invalid'}));}
   if(!artifact||artifact.mode!=='adversarial_smoke_only'||artifact.qualified!==false){
    res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'artifact_not_adversarial_smoke_evidence'}));
   }
   const result=workerRegistry.recordSmoke(artifact.blueprint_hash,artifact,file);
   res.writeHead(result.ok?200:400,{'Content-Type':'application/json'});
   return res.end(JSON.stringify(result.ok?{ok:true,attached:true,worker_id:result.worker.worker_id,last_smoke:result.worker.last_smoke}:{ok:false,error:result.error}));
  }catch(err){
   res.writeHead(400,{'Content-Type':'application/json'});
   return res.end(JSON.stringify({ok:false,error:String(err.message||err)}));
  }
 }
 if(req.method==='POST'&&req.url==='/api/forge/evaluate'){
  const origin=req.headers.origin||'';
  if(origin&&origin!=='http://127.0.0.1:8800'&&origin!=='http://localhost:8800'){res.writeHead(403,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Cross-origin request denied'}));}
  if(modelWorkloadBusy()){res.writeHead(409,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'another local model workload is active'}));}
  if(!modelWorkloadAdmission()){res.writeHead(503,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'adversarial evaluation paused: available RAM is below 1 GiB'}));}
  let raw='';
  try{
   for await(const chunk of req){raw+=chunk.toString('utf8');if(Buffer.byteLength(raw)>32768){res.writeHead(413,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Evaluation request exceeds 32 KiB'}));}}
   const body=JSON.parse(raw||'{}');
   const validation=validateBlueprint(body.blueprint);
   if(!validation.ok){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'blueprint_invalid',errors:validation.errors}));}
   if(!WORKER_MODEL_ALLOWLIST.includes(body.model)){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'model_not_allowlisted'}));}
   if(modelWorkloadBusy()){res.writeHead(409,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'another local model workload is active'}));}
   if(!modelWorkloadAdmission()){res.writeHead(503,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'adversarial evaluation paused: available RAM is below 1 GiB'}));}
   const startedAt=new Date().toISOString();
   forgeEvaluationRun={running:true,startedAt,finishedAt:null,error:null,result:null,artifact_file:null,model:body.model,worker_id:body.blueprint.id,blueprint_hash:createBlueprint(body.blueprint).blueprint_hash,progress:{completed:0,total:10,profile:null,passed:null}};
   setImmediate(async()=>{
    try{
     const result=await runAdversarialSmokeSuite({model:body.model,blueprint:body.blueprint},{timeoutMs:20000,onProgress:progress=>{forgeEvaluationRun={...forgeEvaluationRun,progress};}});
     const file='worker-forge-eval-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
     fs.mkdirSync(LOCALAI,{recursive:true});
     fs.writeFileSync(path.join(LOCALAI,file),JSON.stringify(result,null,2),'utf8');
     const registryUpdate=workerRegistry.recordSmoke(result.blueprint_hash,result,file);
     forgeEvaluationRun={...forgeEvaluationRun,running:false,finishedAt:new Date().toISOString(),result,artifact_file:file,registryUpdate:{ok:registryUpdate.ok,error:registryUpdate.error||null}};
    }catch(err){
     forgeEvaluationRun={...forgeEvaluationRun,running:false,finishedAt:new Date().toISOString(),error:String(err&&err.message||err)};
    }
   });
   res.writeHead(202,{'Content-Type':'application/json'});
   return res.end(JSON.stringify({ok:true,accepted:true,run:{running:true,startedAt,model:body.model,worker_id:body.blueprint.id,mode:'adversarial_smoke_only'}}));
  }catch(err){
   res.writeHead(400,{'Content-Type':'application/json'});
   return res.end(JSON.stringify({ok:false,error:String(err.message||err)}));
  }
 }
 if(req.method==='GET'&&req.url==='/api/forge/evaluation-status'){
  res.writeHead(200,{'Content-Type':'application/json'});
  return res.end(JSON.stringify({ok:true,...forgeEvaluationRun}));
 }
 if(req.method==='GET'&&req.url==='/api/worker/status'){
  res.writeHead(200,{'Content-Type':'application/json'});
  return res.end(JSON.stringify({ok:true,run:workerRun,latest:latestWorkerResults(LOCALAI)}));
 }
 if(req.method==='GET'&&req.url==='/api/forge/plan'){
  const plan=buildEvaluationMatrix(FORGE_AXES,{maxCases:2048});
  res.writeHead(200,{'Content-Type':'application/json'});
  return res.end(JSON.stringify({ok:true,state:'plan_ready_not_executed',axis_order:plan.axis_order,shape:plan.shape,cell_count:plan.cell_count,matrix_hash:plan.matrix_hash,adversarial_profiles:REQUIRED_ADVERSARIAL_PROFILES,axes:FORGE_AXES,note:'Plan only. No model weights trained and no candidate code executed.'}));
 }
 if(req.method==='POST'&&(req.url==='/api/worker/run'||req.url==='/api/worker/retry')){
  const origin=req.headers.origin||'';
  if(origin&&origin!=='http://127.0.0.1:8800'&&origin!=='http://localhost:8800'){res.writeHead(403,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Cross-origin request denied'}));}
  if(modelWorkloadBusy()){res.writeHead(409,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'another local model workload is active'}));}
  if(!modelWorkloadAdmission()){res.writeHead(503,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'model worker admission paused: available RAM is below 1 GiB'}));}
  const isRetry=req.url==='/api/worker/retry';
  let requestedModels=WORKER_MODEL_ALLOWLIST.slice();
  if(isRetry){
   let raw='';
   try{
    for await(const chunk of req){raw+=chunk.toString('utf8');if(Buffer.byteLength(raw)>4096){res.writeHead(413,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Retry request exceeds 4 KiB'}));}}
    const body=JSON.parse(raw||'{}');
    if(!Array.isArray(body.models)||body.models.length<1||body.models.length>WORKER_MODEL_ALLOWLIST.length||
       body.models.some(model=>typeof model!=='string'||!WORKER_MODEL_ALLOWLIST.includes(model))||
       new Set(body.models).size!==body.models.length){
      res.writeHead(400,{'Content-Type':'application/json'});
      return res.end(JSON.stringify({ok:false,error:'Retry requires a unique, non-empty list of allowlisted model tags'}));
    }
    requestedModels=body.models;
   }catch(err){
    res.writeHead(400,{'Content-Type':'application/json'});
    return res.end(JSON.stringify({ok:false,error:'Invalid retry JSON: '+String(err.message||err)}));
   }
  }
  if(modelWorkloadBusy()){res.writeHead(409,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'another local model workload is active',workerRun}));}
  if(!modelWorkloadAdmission()){res.writeHead(503,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'model worker admission paused: available RAM is below 1 GiB'}));}
  if(!fs.existsSync(WORKER_SCRIPT)){res.writeHead(500,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Worker script missing'}));}
  const powershell=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  let workerStdout='',workerStderr='',spawnError=null;
  const args=['-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-File',WORKER_SCRIPT,'-OutputDirectory',LOCALAI];
  if(isRetry)args.push('-Models',...requestedModels);
  const child=cp.spawn(powershell,args,{windowsHide:true,cwd:path.dirname(WORKER_SCRIPT),env:process.env,stdio:['ignore','pipe','pipe']});
  workerRun={running:true,phase:'generating',pid:child.pid||null,startedAt:new Date().toISOString(),finishedAt:null,exitCode:null,error:null,stdout:'',stderr:'',journalPublish:null,requestedModels,runType:isRetry?'retry':'full'};
  child.stdout.on('data',chunk=>{workerStdout=(workerStdout+chunk.toString()).slice(-8000);});
  child.stderr.on('data',chunk=>{workerStderr=(workerStderr+chunk.toString()).slice(-8000);});
  child.on('error',e=>{spawnError=String(e.message||e);});
  child.on('close',async code=>{
   const startedAt=workerRun.startedAt;
   workerRun={...workerRun,phase:'publishing',exitCode:code,error:spawnError||(code!==0?(workerStderr.trim()||'Worker batch exited with code '+code):null),stdout:workerStdout,stderr:workerStderr};
   const artifact=latestWorkerResults(LOCALAI,Date.parse(startedAt||'')||Date.now());
   let journalPublish;
   if(artifact)journalPublish=await publishWorkerResultsToJournal(artifact);
   else journalPublish={state:'blocked',reason:'No result artifact was written during this batch',published:0,duplicate:0,failed:0,errors:[]};
   workerRun={...workerRun,running:false,phase:'finished',finishedAt:new Date().toISOString(),journalPublish};
  });
  res.writeHead(202,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:true,accepted:true,workerRun}));
 }
 if(req.method==='GET'&&req.url==='/api/loki/profile'){
  const role=ROLES.find(item=>item.id===LOKI_PROFILE.aliasOf);
  if(!role){res.writeHead(503,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'loki_role_not_registered'}));}
  res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  return res.end(JSON.stringify({ok:true,status:'registered_idle_not_executing',profile:LOKI_PROFILE,role:{id:role.id,title:role.title,codename:role.codename,dependsOn:role.dependsOn,task:role.task},outputContract:ROLE_OUTPUT_CONTRACTS[role.id],executionBoundary:'Role is available in the 16-role DAG; this read-only endpoint does not dispatch a run. Model output remains untrusted until independently reviewed.'}));
 }
 if(req.url==='/api/mesh/tasks'&&req.method==='GET'){
  try{const r=await fetch('http://127.0.0.1:8081/api/mesh/tasks',{signal:AbortSignal.timeout(1800)});const data=await r.json();res.writeHead(r.status,{'Content-Type':'application/json'});return res.end(JSON.stringify(data));}
  catch(err){res.writeHead(503,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'mesh_unavailable: '+String(err.message||err)}));}
 }
 if(req.method==='POST'&&req.url==='/api/inbox/reconcile'){
  if(!allowedDashboardOrigin(req.headers.origin)){res.writeHead(403,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Cross-origin request denied'}));}
  try{
   const [ir,mr]=await Promise.all([fetch(TASK_INBOX_URL+'/api/tasks?limit=100',{signal:AbortSignal.timeout(2500)}),fetch(MESH_BRIDGE_URL+'/api/mesh/tasks',{signal:AbortSignal.timeout(2500)})]);
   const inbox=await ir.json(),mesh=await mr.json();if(!ir.ok||!inbox.ok)throw Error('task_inbox_unavailable');if(!mr.ok||!mesh.ok)throw Error('mesh_unavailable');
   const latest=new Map();for(const event of readApprovalLedger())latest.set(event.taskId,event);
   const meshById=new Map((mesh.tasks||[]).map(item=>[item.task_id,item]));
   let reconciled=0,errors=0;const details=[];
   for(const task of inbox.tasks||[]){
    const dispatch=latest.get(task.taskId)||null,meshTask=dispatch&&dispatch.meshTaskId?(meshById.get(dispatch.meshTaskId)||await fetchMeshTask(dispatch.meshTaskId)):null;
    if(!dispatch||!meshTask)continue;
    try{const result=await reconcileInboxTaskRecord(task,meshTask,dispatch);reconciled+=result.transitions;if(result.transitions)details.push({taskId:task.taskId,status:result.taskRecord.status,transitions:result.transitions});}
    catch(error){errors++;details.push({taskId:task.taskId,error:String(error.message||error).slice(0,240)});}
   }
   res.writeHead(errors?207:200,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({ok:errors===0,reconciled,errors,details}));
  }catch(err){res.writeHead(503,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({ok:false,error:String(err.message||err)}));}
 }
 if(req.method==='GET'&&req.url==='/api/inbox/tasks'){
  try{
   const [ir,mr]=await Promise.all([fetch(TASK_INBOX_URL+'/api/tasks?limit=100',{signal:AbortSignal.timeout(2000)}),fetch(MESH_BRIDGE_URL+'/api/mesh/tasks',{signal:AbortSignal.timeout(2000)})]);
   const inbox=await ir.json(),mesh=await mr.json();if(!ir.ok||!inbox.ok)throw Error('task_inbox_unavailable');if(!mr.ok||!mesh.ok)throw Error('mesh_unavailable');
   const ledger=readApprovalLedger(),latest=new Map();for(const e of ledger)latest.set(e.taskId,e);
   const meshById=new Map((mesh.tasks||[]).map(t=>[t.task_id,t]));
   const tasks=await Promise.all((inbox.tasks||[]).map(async t=>{const dispatch=latest.get(t.taskId)||null;let meshTask=dispatch&&dispatch.meshTaskId?meshById.get(dispatch.meshTaskId)||null:null;if(!meshTask&&dispatch&&dispatch.meshTaskId)meshTask=await fetchMeshTask(dispatch.meshTaskId);return {...t,dispatch,meshTask};}));
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({ok:true,total:tasks.length,tasks}));
  }catch(err){res.writeHead(503,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({ok:false,error:String(err.message||err)}));}
 }
 if(req.method==='POST'&&req.url==='/api/inbox/dispatch-approved'){
  const origin=req.headers.origin||'';if(!allowedDashboardOrigin(origin)){res.writeHead(403,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Cross-origin request denied'}));}
  let raw='';try{for await(const chunk of req){raw+=chunk.toString('utf8');if(Buffer.byteLength(raw)>8192){res.writeHead(413,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Approval request exceeds 8 KiB'}));}}}catch(err){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'invalid_request_body'}));}
  let b;try{b=JSON.parse(raw||'{}')}catch{res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'invalid_json'}));}
  if(!b||b.approved!==true||typeof b.taskId!=='string'||!b.taskId.trim()||b.taskId.length>128){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'explicit_approval_and_taskId_required'}));}
  try{
   const inboxResponse=await fetch(TASK_INBOX_URL+'/api/tasks/'+encodeURIComponent(b.taskId),{signal:AbortSignal.timeout(2000)});const inboxData=await inboxResponse.json();if(!inboxResponse.ok||!inboxData.ok||!inboxData.taskRecord){res.writeHead(404,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'proposal_not_found'}));}
   const task=inboxData.taskRecord,meta=task.metadata||{};
   if(meta.test===true||meta.executionAllowed!==true){res.writeHead(403,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'proposal_not_authorized_for_execution'}));}
   const dispatch=meta.dispatch;if(!dispatch||!['hash_task','model_task'].includes(dispatch.type)||!dispatch.payload||typeof dispatch.payload!=='object'||Array.isArray(dispatch.payload)){res.writeHead(422,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'bounded_dispatch_metadata_required'}));}
   let payload=dispatch.payload;
   if(dispatch.type==='hash_task'){const rounds=payload.rounds===undefined?1:payload.rounds;if(typeof payload.input!=='string'||payload.input.length>2000||!Number.isInteger(rounds)||rounds<1||rounds>100000){res.writeHead(422,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'invalid_bounded_hash_payload'}));}payload={input:payload.input,rounds};}
   if(dispatch.type==='model_task'){if(typeof payload.prompt!=='string'||!payload.prompt.trim()||payload.prompt.length>3000){res.writeHead(422,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'invalid_bounded_model_payload'}));}const model=payload.model||'heavenzfire-qwen-0.5b';if(!WORKER_MODEL_ALLOWLIST.includes(model)){res.writeHead(422,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'model_not_allowlisted'}));}payload={prompt:payload.prompt,model};}
   const ledger=readApprovalLedger(),prior=ledger.find(e=>e.taskId===task.taskId&&e.status==='dispatched');
   let approvedTask=task;
   if(task.status==='proposed'&&task.approvalState==='pending'){approvedTask=await transitionInboxTask(task.taskId,{nextStatus:'approved',approvalState:'approved',actor:'unified-field-dashboard-explicit-approval',evidenceItem:{kind:'human_approval',summary:'Operator explicitly approved this bounded task in the local dashboard.'}});}
   else if(!(task.status==='approved'&&task.approvalState==='approved')&&!(prior&&['running','completed','failed','review_required'].includes(task.status))){res.writeHead(409,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'proposal_not_eligible_for_dispatch',status:task.status,approvalState:task.approvalState}));}
   if(prior){const existingMesh=await fetchMeshTask(prior.meshTaskId);if(existingMesh){try{const reconciled=await reconcileInboxTaskRecord(approvedTask,existingMesh,prior);approvedTask=reconciled.taskRecord;}catch{}}res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:true,duplicate:true,taskId:task.taskId,meshTaskId:prior.meshTaskId,status:approvedTask.status}));}
   if(approvedTask.status==='running'){res.writeHead(409,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'task_running_without_dispatch_ledger'}));}
   const upstream=await fetch(MESH_BRIDGE_URL+'/api/mesh/enqueue',{method:'POST',headers:meshAuthHeaders(),body:JSON.stringify({type:dispatch.type,payload,client_task_id:task.taskId}),signal:AbortSignal.timeout(3000)});const result=await upstream.json();if(!upstream.ok||!result.ok){res.writeHead(upstream.status||502,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:result.error||'mesh_dispatch_failed',approvalState:'approved_retry_safe'}));}
   const event={taskId:task.taskId,goal:task.goal,type:dispatch.type,status:'dispatched',actor:'unified-field-dashboard-explicit-approval',approvedAt:new Date().toISOString(),meshTaskId:result.task_id,payloadSha256:crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex'),duplicate:result.duplicate===true};appendApprovalLedger(event);
   let lifecycleReconciled=false,lifecycleError=null;try{approvedTask=await transitionInboxTask(task.taskId,{nextStatus:'running',approvalState:'approved',actor:'unified-field-dashboard-dispatch',evidenceItem:{kind:'mesh_dispatch',summary:'Accepted by mesh task '+result.task_id+' with state '+String(result.status||'queued')+'.'}});lifecycleReconciled=true;}catch(error){lifecycleError=String(error.message||error).slice(0,240);}
   res.writeHead(202,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({ok:true,duplicate:result.duplicate===true,taskId:task.taskId,meshTaskId:result.task_id,status:result.status||'queued',sourceTaskStatus:approvedTask.status,lifecycleReconciled,lifecycleError}));
  }catch(err){res.writeHead(502,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({ok:false,error:String(err.message||err)}));}
 }
 if(req.url==='/api/mesh/enqueue'&&req.method==='POST'){
  const origin=req.headers.origin||'';
  if(origin&&origin!=='http://127.0.0.1:8800'&&origin!=='http://localhost:8800'){res.writeHead(403,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Cross-origin request denied'}));}
  let raw='';
  try{
   for await(const chunk of req){raw+=chunk.toString('utf8');if(Buffer.byteLength(raw)>4096){res.writeHead(413,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Task request exceeds 4 KiB'}));}}
   const b=JSON.parse(raw||'{}');
   if(!b||typeof b!=='object'||Array.isArray(b)||!['hash_task','model_task'].includes(b.type)){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Only bounded hash_task and model_task are available'}));}
   const p=b.payload||{};
   if(b.type==='hash_task'&&(typeof p.input!=='string'||p.input.length>2000||!Number.isInteger(p.rounds||1)||(p.rounds||1)<1||(p.rounds||1)>100000)){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Hash task requires input <= 2000 chars and rounds 1-100000'}));}
   if(b.type==='model_task'&&(typeof p.prompt!=='string'||p.prompt.trim().length<1||p.prompt.length>3000)){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Model task requires a prompt of 1-3000 characters'}));}
   const upstream=await fetch(MESH_BRIDGE_URL+'/api/mesh/enqueue',{method:'POST',headers:meshAuthHeaders(),body:JSON.stringify({type:b.type,payload:p}),signal:AbortSignal.timeout(2500)});
   const data=await upstream.json();res.writeHead(upstream.status,{'Content-Type':'application/json'});return res.end(JSON.stringify(data));
  }catch(err){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:String(err.message||err)}));}
 }
 if(req.method==='GET'&&req.url==='/api/azrael/status'){
  try{const status=await inspectAzrael();res.writeHead(status.ok?200:503,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify(status));}catch(err){res.writeHead(503,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({ok:false,status:'unavailable',error:String(err.message||err)}));}
 }
 if((req.url==='/api/avatar/health'||req.url==='/api/avatar/vision-health')&&req.method==='GET'){
  const target=req.url==='/api/avatar/health'?'http://127.0.0.1:8797/api/health':'http://127.0.0.1:11802/health';
  try{const r=await fetch(target,{signal:AbortSignal.timeout(1800)});const data=await r.json();res.writeHead(r.status,{'Content-Type':'application/json'});return res.end(JSON.stringify(data));}
  catch(err){res.writeHead(503,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:String(err.message||err)}));}
 }
 if(req.method==='GET'&&req.url==='/api/build/targets'){
  res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});
  return res.end(JSON.stringify({ok:true,targets:buildTargetStatus(),journal:BUILD_JOURNAL.inspect()}));
 }
 if(req.method==='GET'&&req.url.startsWith('/api/build/source?')){
  const u=new URL(req.url,'http://127.0.0.1:8800'),name=u.searchParams.get('file');
  if(typeof name!=='string'||!BUILD_TARGETS.includes(name)){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'file_not_allowlisted'}));}
  try{const file=path.join(ROOT,'UnifiedField','QuantumLab',name),st=fs.lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||st.size>1048576)throw Error('target_not_regular_or_exceeds_1MiB');const content=fs.readFileSync(file,'utf8');return res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}),res.end(JSON.stringify({ok:true,file:name,content,sha256:crypto.createHash('sha256').update(Buffer.from(content,'utf8')).digest('hex')}));}
  catch(err){res.writeHead(404,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:String(err.message||err)}));}
 }
 if(req.method==='POST'&&req.url==='/api/build/apply'){
  const origin=req.headers.origin||'';
  if(origin&&origin!=='http://127.0.0.1:8800'&&origin!=='http://localhost:8800'){res.writeHead(403,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Cross-origin request denied'}));}
  let raw='';
  try{
   for await(const chunk of req){raw+=chunk.toString('utf8');if(Buffer.byteLength(raw)>300000){res.writeHead(413,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Patch request exceeds 300 KiB'}));}}
   const result=applyScopedBuild(JSON.parse(raw||'{}'));
   res.writeHead(result.ok?200:(result.conflict?409:400),{'Content-Type':'application/json; charset=utf-8'});
   return res.end(JSON.stringify(result));
  }catch(err){res.writeHead(400,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({ok:false,error:String(err.message||err)}));}
 }
 if(req.method==='GET'&&req.url==='/api/build/tasks'){
  res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});
  return res.end(JSON.stringify({ok:true,...BUILD_JOURNAL.inspect()}));
 }
 if(req.method==='GET'&&req.url==='/fabric/status'){
  const state=fabricRuntime.status();
  res.writeHead(state.ok?200:503,{'Content-Type':'application/json; charset=utf-8'});
  return res.end(JSON.stringify(state));
 }
 if(req.method==='GET'&&req.url.startsWith('/fabric/runs/')){
  const runId=decodeURIComponent(req.url.slice('/fabric/runs/'.length));
  if(!/^fabric-[A-Za-z0-9-]{8,100}$/.test(runId)){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'invalid_run_id'}));}
  const record=fabricRuntime.getRun(runId);
  res.writeHead(record?200:404,{'Content-Type':'application/json; charset=utf-8'});
  return res.end(JSON.stringify(record||{ok:false,error:'run_not_found'}));
 }
 if(req.method==='POST'&&req.url==='/fabric/run'){
  if(!allowedDashboardOrigin(req.headers.origin||'')){res.writeHead(403,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Cross-origin request denied'}));}
  let raw='';
  try{
   for await(const chunk of req){raw+=chunk.toString('utf8');if(Buffer.byteLength(raw)>16384){res.writeHead(413,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:'objective exceeds 16 KiB'}));}}
   const result=fabricRuntime.startRun(JSON.parse(raw||'{}'));
   res.writeHead(202,{'Content-Type':'application/json; charset=utf-8'});
   return res.end(JSON.stringify({ok:true,...result,status_url:'/fabric/runs/'+encodeURIComponent(result.run_id)}));
  }catch(err){
   const status=Number.isInteger(err.statusCode)?err.statusCode:400;
   res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
   return res.end(JSON.stringify({ok:false,error:String(err.message||err)}));
  }
 }
 if(req.method!=='GET'){res.writeHead(405,{'Content-Type':'text/plain'});return res.end('GET only');}
 if(req.url==='/health'){res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:true,service:'heavenzfire-unified-field-dashboard',host:HOST,port:PORT,mode:'local fixed-worker control',meshAuthConfigured:Boolean(MESH_BEARER_TOKEN),meshBridgeUrl:MESH_BRIDGE_URL}));}
 if(req.url==='/api/compression/status'&&req.method==='GET'){
  res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});
  return res.end(JSON.stringify(compressionStatus()));
 }
 if(req.url==='/api/compression/research'&&req.method==='GET'){
  res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});
  return res.end(JSON.stringify(compressionResearchStatus()));
 }
 if(req.url==='/api/build-model'){
  const targets=buildTargets;
  const services=await Promise.all(targets.map(probe));
  let reg={count:0,workers:[],error:null};try{reg=workerRegistry.list()}catch(e){reg={count:0,workers:[],error:String(e.message||e)}}
  const workers=Array.isArray(reg.workers)?reg.workers:[];
  const qualified=workers.filter(w=>w.qualification&&w.qualification.state==='qualified').length;
  const weightPath=path.join(ROOT,'UnifiedField','QuantumLab','Runtime','Models','qwen2.5-0.5b-instruct-q4_k_m.gguf');
  let weightBytes=null;try{weightBytes=fs.statSync(weightPath).size}catch{}
  const names=['Start-UnifiedField.ps1','heavenzfire-ide.html','heavenzfire-ide-server.cjs','heavenzfire-ai-gateway.cjs','Start-HeavenzFireLocalRuntime.ps1','HeavenzFire-DigitalBrain-Server.cjs','HeavenzFire-DigitalBrain.html','HeavenzFire-Avatar-Vision.py','hfq_compression_bridge.py','Invoke-LocalModelWorkerBatch.ps1','worker-forge.cjs','worker-forge-drafter.cjs','worker-forge-adversarial.cjs','uf-bridge-journal.cjs','heavenzfire-mesh-bridge.cjs'];
  const files=names.map(name=>({name,exists:fs.existsSync(path.join(ROOT,'UnifiedField','QuantumLab',name))}));
  const compression=compressionStatus();
  res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});
  return res.end(JSON.stringify({ok:true,model:readJson(BUILD_MODEL),inference:{model:'heavenzfire-qwen-0.5b',weights:weightPath,weightBytes,api:'http://127.0.0.1:11800/v1',provider:'llama.cpp',usesOllamaApi:false},services,files,compression,compressionResearch:compressionResearchStatus(),workers:{count:reg.count||workers.length,qualified,unqualified:Math.max(0,workers.length-qualified),registry_error:reg.error||null,registry:workers.map(w=>({worker_id:w.worker_id,role:w.role,state:w.state,qualification:w.qualification&&w.qualification.state||'not_qualified',last_smoke:w.last_smoke&&w.last_smoke.state||null}))},forge:{plan_cases:buildEvaluationMatrix(FORGE_AXES,{maxCases:2048}).cell_count,qualification_requires_independent_approval:true},at:new Date().toISOString()}));
 }
 if(req.method==='GET'&&req.url==='/api/worker-fleet'){
  try{res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({ok:true,...workerLeaseRegistry.snapshot()}));}
  catch(err){res.writeHead(503,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({ok:false,error:String(err.message||err).slice(0,240)}));}
 }
 if(req.url==='/api/overview'){
  const [sv]=await Promise.all([Promise.all(endpoints.map(probe))]);
  const guardian=readJson(GUARDIAN);
  const brain=sv.find(s=>s.id==='brain');
  let state=null;try{const r=await fetch('http://127.0.0.1:8797/api/state',{signal:AbortSignal.timeout(1700)});if(r.ok)state=await r.json()}catch{}
  res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});
  return res.end(JSON.stringify({ok:true,at:new Date().toISOString(),services:sv,guardian,tasks:tasks(),brain:state|| (brain&&brain.data)||null,modelWorker:{run:workerRun,latest:latestWorkerResults()},mode:'local monitor + fixed worker batch',host:HOST}));
 }
 if(req.url==='/selene'||req.url==='/selene.html'){
  const AVATAR=path.join(__dirname,'Selene-HeavenzFire.html');
  if(!fs.existsSync(AVATAR)){res.writeHead(404);return res.end('Selene avatar file missing');}
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'self'; connect-src 'self' http://127.0.0.1:11800; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"});
  return fs.createReadStream(AVATAR).pipe(res);
 } if(req.url==='/'||req.url==='/index.html'){
  if(!fs.existsSync(DASH)){res.writeHead(404);return res.end('Dashboard file missing');}
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'self' https://api.github.com; connect-src 'self' http://127.0.0.1:* https://api.github.com; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-src 'self' http://127.0.0.1:8797; frame-ancestors 'none'"});
  let html=fs.readFileSync(DASH,'utf8');
  if(!html.includes('azraelIntegrationCard')){
   const panel=`<section class="card span12" id="azraelIntegrationCard"><div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap"><div><h2>AZRAEL CF-001 · contained simulation integrity</h2><div class="detail">Read-only bridge to the 144-record local emulator. Both ledgers are verified independently; no emulator events are imported as public-interest evidence.</div></div><div class="actions"><span class="pill" id="azraelStatus">CHECKING</span><button id="refreshAzrael">Refresh integration</button></div></div><div class="grid" style="margin-top:12px"><div class="card span3"><div class="eyebrow">Registry / contained</div><div class="metric" id="azraelRegistry">—</div><div class="detail">Textual records only</div></div><div class="card span3"><div class="eyebrow">AZRAEL ledger</div><div class="metric" id="azraelLedger">—</div><div class="detail">Local hash-chain verification</div></div><div class="card span3"><div class="eyebrow">Resilience ledger</div><div class="metric" id="resilienceLedger">—</div><div class="detail">Independent local verification</div></div><div class="card span3"><div class="eyebrow">Safety boundary</div><div class="metric" id="azraelBoundary">—</div><div class="detail">Execution / network default-deny</div></div></div><div class="detail" id="azraelNote" style="margin-top:10px">Waiting for loopback verification…</div></section>`;
   const script=`<script>(()=>{const el=id=>document.getElementById(id);async function refreshAzraelIntegration(){const b=el('refreshAzrael');if(b)b.disabled=true;try{const r=await fetch('/api/azrael/status',{cache:'no-store'});const x=await r.json();el('azraelStatus').textContent=(x.status||'unknown').toUpperCase();el('azraelStatus').className='pill '+(x.ok?'ok':(x.status==='unavailable'?'bad':'warn'));const a=x.registry||{},l=x.azraelLedger||{},e=x.resilienceEvidenceLedger||{},d=x.boundary||{};el('azraelRegistry').textContent=(a.contained??'—')+'/'+(a.total??'—');el('azraelLedger').textContent=(l.valid?'VALID':'INVALID')+' · '+(l.entries??'—');el('resilienceLedger').textContent=(e.valid?'VALID':'INVALID')+' · '+(e.entries??'—');el('azraelBoundary').textContent=(d.exec||'?')+' / '+(d.network||'?');el('azraelNote').textContent=(x.linkage||x.error||'No integration details')+' '+(x.limitations||[]).join(' ');if(!r.ok)throw Error(x.status||('HTTP '+r.status));}catch(e){el('azraelStatus').textContent='INTEGRATION DEGRADED';el('azraelStatus').className='pill bad';el('azraelNote').textContent='Read-only source check failed: '+String(e.message||e);}finally{if(b)b.disabled=false;}}el('refreshAzrael').addEventListener('click',refreshAzraelIntegration);refreshAzraelIntegration();setInterval(refreshAzraelIntegration,10000);})();</script>`;
   if(html.includes('</main>'))html=html.replace('</main>',panel+'</main>');
   html=html.replace('</body>',script+'</body>');
  }
  return res.end(html);
 }
 res.writeHead(404,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:false,error:'Not found'}));
});
server.listen(PORT,HOST,()=>console.log('HeavenzFire Unified Field Dashboard listening at http://'+HOST+':'+PORT));
process.on('SIGINT',()=>server.close(()=>process.exit(0)));
