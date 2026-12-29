'use strict';
const http=require('node:http'),{fork}=require('node:child_process'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),OUT=path.join(ROOT,'artifacts/swarm-proof'),TOKEN=process.env.SWARM_TEST_TOKEN||crypto.randomBytes(32).toString('hex'),WORKER=path.join(__dirname,'worker.cjs'),jobs=new Map();
const send=(res,status,body)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(body));};
const readBody=req=>new Promise((resolve,reject)=>{let s='';req.on('data',c=>{s+=c;if(s.length>16384)reject(Error('body_too_large'));});req.on('end',()=>{try{resolve(JSON.parse(s||'{}'));}catch(e){reject(e);}});req.on('error',reject);});
async function execute(job){
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519'),chunks=Array.from({length:job.workers},()=>[]);
 for(let i=0;i<job.dots;i++)chunks[i%job.workers].push({id:'dot-'+String(i).padStart(5,'0'),value:i});
 const all=[];let completedWorkers=0;
 await Promise.all(chunks.map((dots,worker)=>new Promise((resolve,reject)=>{
  const child=fork(WORKER,[],{execArgv:['--max-old-space-size=32'],stdio:['ignore','ignore','inherit','ipc']});let ready=false,finished=false;
  const timer=setTimeout(()=>{if(!finished){child.kill('SIGKILL');reject(Error('worker_'+worker+'_timeout'));}},60000);
  child.on('message',m=>{if(m.type==='ready'&&!ready){ready=true;child.send({type:'run',worker,dots});}else if(m.type==='complete'&&!finished){finished=true;clearTimeout(timer);all.push(...m.receipts);completedWorkers++;child.disconnect();resolve();}});
  child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('exit',code=>{if(!finished){clearTimeout(timer);reject(Error('worker_'+worker+'_exit_'+code));}});
 })));
 const unique=new Set(all.map(r=>r.dotId)),payload={schemaVersion:1,jobId:job.jobId,requestedWorkers:job.workers,requestedDots:job.dots,completedWorkers,completedDots:all.length,uniqueReceipts:unique.size,duplicateReceipts:all.length-unique.size,errors:0,receiptsSha256:crypto.createHash('sha256').update(JSON.stringify(all)).digest('hex'),createdAt:new Date().toISOString()};
 const signature=crypto.sign(null,Buffer.from(JSON.stringify(payload)),privateKey).toString('base64'),verified=crypto.verify(null,Buffer.from(JSON.stringify(payload)),publicKey,Buffer.from(signature,'base64')),proof={...payload,signature,publicKey:publicKey.export({type:'spki',format:'pem'}),signatureVerified:verified};
 fs.mkdirSync(OUT,{recursive:true});fs.writeFileSync(path.join(OUT,'swarm-proof.json'),JSON.stringify(proof,null,2)+'\n');fs.writeFileSync(path.join(OUT,'receipts.jsonl'),all.map(x=>JSON.stringify(x)).join('\n')+'\n');job.result=proof;job.status='completed';
}
const server=http.createServer(async(req,res)=>{
 if(req.url==='/health'&&req.method==='GET')return send(res,200,{ok:true,service:'sandbox-direct-swarm-api'});
 if(!String(req.headers.authorization||'').startsWith('Bearer ')||req.headers.authorization.slice(7)!==TOKEN)return send(res,401,{error:'unauthorized'});
 if(req.url==='/swarm/launch'&&req.method==='POST'){try{const b=await readBody(req),key=req.headers['idempotency-key'];if(b.workers!==64||b.dots!==10000||!Number.isInteger(b.workers)||!Number.isInteger(b.dots)||typeof key!=='string'||!key)return send(res,400,{error:'expected_exact_64x10000_and_idempotency_key'});if(jobs.has(key))return send(res,200,{idempotentReplay:true,job:jobs.get(key)});const job={jobId:crypto.randomUUID(),workers:b.workers,dots:b.dots,status:'running'};jobs.set(key,job);execute(job).catch(e=>{job.status='failed';job.error=e.message;});return send(res,202,{job});}catch(e){return send(res,400,{error:e.message});}}
 if(req.url.startsWith('/swarm/status')&&req.method==='GET')return send(res,200,{jobs:[...jobs.values()]});return send(res,404,{error:'not_found'});
});
server.listen(0,'127.0.0.1',async()=>{
 const base='http://127.0.0.1:'+server.address().port,unauth=await fetch(base+'/swarm/launch',{method:'POST',body:'{}'});if(unauth.status!==401)throw Error('auth_fail_closed_test_failed');
 const headers={authorization:'Bearer '+TOKEN,'content-type':'application/json','idempotency-key':'proof-64x10000'},launch=await fetch(base+'/swarm/launch',{method:'POST',headers,body:JSON.stringify({workers:64,dots:10000})});if(launch.status!==202)throw Error('launch_failed_'+launch.status);const first=await launch.json(),replay=await fetch(base+'/swarm/launch',{method:'POST',headers,body:JSON.stringify({workers:64,dots:10000})}),replayBody=await replay.json();if(replay.status!==200||!replayBody.idempotentReplay||replayBody.job.jobId!==first.job.jobId)throw Error('idempotency_test_failed');
 const until=Date.now()+120000;while(Date.now()<until){const r=await fetch(base+'/swarm/status',{headers:{authorization:'Bearer '+TOKEN}}),d=await r.json(),j=d.jobs.find(x=>x.jobId===first.job.jobId);if(j.status==='completed'){const p=j.result;if(p.completedDots!==10000||p.uniqueReceipts!==10000||p.duplicateReceipts!==0||p.completedWorkers!==64||!p.signatureVerified)throw Error('proof_assertion_failed');console.log(JSON.stringify({httpLaunch:launch.status,authDenied:unauth.status,idempotentReplay:replay.status,jobId:j.jobId,workers:p.completedWorkers,dots:p.completedDots,uniqueReceipts:p.uniqueReceipts,duplicates:p.duplicateReceipts,signatureVerified:p.signatureVerified},null,2));server.close();return;}if(j.status==='failed')throw Error(j.error);await new Promise(r=>setTimeout(r,100));}throw Error('job_timeout');
});
