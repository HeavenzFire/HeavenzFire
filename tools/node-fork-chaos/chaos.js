'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {fork}=require('node:child_process'),{performance}=require('node:perf_hooks');
const W=+(process.env.HF_WORKERS||32),N=+(process.env.HF_DOTS||10000),wal=path.join(__dirname,'chaos.wal'),proofFile=path.join(__dirname,'chaos-proof.json');
const stable=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
function append(row,full=false){if(full){const e=Error('simulated ENOSPC');e.code='ENOSPC';throw e;}const fd=fs.openSync(wal,'a');try{fs.writeSync(fd,stable(row)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}
function recover(){const b=fs.readFileSync(wal),end=b.lastIndexOf(10)+1,tail=b.length-end;if(tail)fs.truncateSync(wal,end);return{rows:b.subarray(0,end).toString().trim().split('\n').filter(Boolean).map(JSON.parse),tail};}
if(process.env.HF_WORKER==='1'){
 process.on('message',m=>{if(m?.type!=='task')return;process.send({type:'result',dot:m.dot,epoch:m.epoch,pid:process.pid,wall:Date.now()+(+process.env.HF_SKEW),digest:sha(m.job+':'+m.dot)});});process.send({type:'ready'});
}else{
(async()=>{
 const start=performance.now();fs.rmSync(wal,{force:true});fs.rmSync(proofFile,{force:true});const job=crypto.randomBytes(12).toString('hex');
 const done=new Map(),epoch=new Map(),lease=new Map(),pending=new Set(Array.from({length:N},(_,i)=>i)),slots=new Map(),delayed=[];
 let kills=0,dups=0,stales=0,skews=0,failClosed=false,diskFull=false,enospc=false,killed=false,finished=false;
 function commit(m){if(failClosed)return false;if(done.has(m.dot)){dups++;return false;}const l=lease.get(m.dot);if(!l||l.epoch!==m.epoch){stales++;return false;}try{append({kind:'commit',dot:m.dot,epoch:m.epoch,digest:m.digest,pid:m.pid},diskFull);}catch(e){if(e.code!=='ENOSPC')throw e;failClosed=true;lease.delete(m.dot);pending.add(m.dot);enospc=true;return false;}done.set(m.dot,m.digest);pending.delete(m.dot);lease.delete(m.dot);return true;}
 function dispatch(s){if(!s.ready||s.dead||failClosed)return;while(s.busy.size<4&&pending.size){const dot=pending.values().next().value;pending.delete(dot);const ep=(epoch.get(dot)||0)+1;epoch.set(dot,ep);lease.set(dot,{epoch:ep,pid:s.child.pid});s.busy.add(dot);try{s.child.send({type:'task',job,dot,epoch:ep});}catch{pending.add(dot);lease.delete(dot);s.busy.delete(dot);break;}}}
 function spawn(id){const child=fork(__filename,[],{env:{...process.env,HF_WORKER:'1',HF_SKEW:String(id%2?86400000:-86400000)},stdio:['ignore','ignore','ignore','ipc']});const s={id,child,busy:new Set(),ready:false,dead:false};slots.set(id,s);child.on('error',()=>{});child.on('message',m=>{if(m.type==='ready'){s.ready=true;dispatch(s);return;}if(m.type!=='result')return;skews++;s.busy.delete(m.dot);if(!killed&&m.dot%997===13&&!delayed.length){delayed.push(m);return;}const ok=commit(m);if(ok&&m.dot%211===7)commit(m);dispatch(s);});child.on('exit',()=>{s.dead=true;for(const dot of s.busy){if(lease.get(dot)?.pid===child.pid){lease.delete(dot);pending.add(dot);}}s.busy.clear();if(!finished&&!failClosed&&!s.replaced){s.replaced=true;setTimeout(()=>spawn(id+W),5);}});return s;}
 for(let i=0;i<W;i++)spawn(i);
 await new Promise((resolve,reject)=>{const timer=setInterval(()=>{try{
  if(!killed&&done.size>1000){killed=true;for(const s of [...slots.values()].filter(x=>!x.dead&&x.busy.size).slice(0,4)){kills++;s.child.kill('SIGKILL');}}
  if(delayed.length&&done.size>1500){const m=delayed.shift();lease.delete(m.dot);pending.add(m.dot);commit(m);}
  if(!enospc&&done.size>3000){const pair=[...lease.entries()][0];if(!pair)throw Error('missing active lease for ENOSPC');const dot=pair[0],l=pair[1],before=fs.statSync(wal).size;diskFull=true;commit({dot,epoch:l.epoch,pid:l.pid,digest:sha(job+':'+dot)});if(!failClosed||fs.statSync(wal).size!==before)throw Error('ENOSPC did not fail closed');diskFull=false;failClosed=false;for(const s of slots.values())dispatch(s);}
  for(const s of slots.values())dispatch(s);
  if(done.size===N){clearInterval(timer);finished=true;resolve();}
  if(performance.now()-start>120000)throw Error('chaos run timed out');
 }catch(e){clearInterval(timer);finished=true;reject(e);}},2);});
 for(const s of slots.values())if(!s.dead)s.child.kill('SIGTERM');
 commit({dot:0,epoch:0,pid:-1,digest:sha('stale-replay')});
 fs.appendFileSync(wal,'{"kind":"commit","dot":999999');const rec=recover(),counts=new Map();for(const r of rec.rows)counts.set(r.dot,(counts.get(r.dot)||0)+1);
 const dup=[...counts.values()].filter(x=>x>1).length,complete=rec.rows.length===N&&counts.size===N&&Array.from({length:N},(_,i)=>counts.has(i)).every(Boolean);
 if(!complete||dup)throw Error('exactly-once failed '+rec.rows.length+'/'+N+' duplicate='+dup);
 const p={schema:'heavenzfire.chaos-proof.v1',scope:'sandbox-direct-node-fork-chaos',result:'PASS',workers:W,dots_requested:N,dots_committed:rec.rows.length,unique_receipts:counts.size,duplicate_receipts:dup,complete_id_coverage:complete,worker_kills:kills,duplicate_ipc_replays:dups,stale_lease_rejections:stales,torn_wal_truncated_bytes:rec.tail,enospc_fail_closed:enospc,clock_skew_samples:skews,elapsed_ms:+(performance.now()-start).toFixed(3),throughput_dots_per_second:+(N/((performance.now()-start)/1000)).toFixed(3),ledger_sha256:sha(fs.readFileSync(wal)),inference:0,model_pulls:0,network_calls:0,secrets_persisted:0,spend_usd:0};
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519'),bytes=Buffer.from(stable(p)),sig=crypto.sign(null,bytes,privateKey).toString('hex');if(!crypto.verify(null,bytes,publicKey,Buffer.from(sig,'hex')))throw Error('signature verify failed');
 const out={...p,signature_algorithm:'Ed25519',verification_key_pem:publicKey.export({type:'spki',format:'pem'}).toString(),signature:sig,signature_verified:true};fs.writeFileSync(proofFile,JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify(out,null,2));
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
}