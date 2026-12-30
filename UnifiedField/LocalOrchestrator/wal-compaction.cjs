'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const VERSION=1, MAX_LINE=1024*1024;
const json=v=>JSON.stringify(v), hash=v=>crypto.createHash('sha256').update(json(v)).digest('hex');
function syncDir(d){let f;try{f=fs.openSync(d,'r');fs.fsyncSync(f);}catch(e){if(!['EINVAL','ENOTSUP','EISDIR','EPERM'].includes(e.code))throw e;}finally{if(f!==undefined)fs.closeSync(f);}}
function atomic(file,data){const tmp=file+'.tmp-'+crypto.randomUUID(),fd=fs.openSync(tmp,'wx',0o600);try{fs.writeFileSync(fd,data);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(tmp,file);syncDir(path.dirname(file));}
function alive(pid){try{process.kill(pid,0);return true;}catch(e){return e.code==='EPERM';}}
function createWalCompactor(o={}){
 if(!o.filePath)throw new TypeError('wal_file_path_required');
 const file=path.resolve(o.filePath),dir=path.dirname(file),snap=file+'.snapshot.json',prev=snap+'.previous',lock=file+'.lock',base=path.basename(file);
 const maxSegments=Math.max(1,Math.min(32,o.maxSegments||4)),maxBytes=o.compactBytes||1024*1024,maxCount=o.compactRecords||1000,interval=o.compactIntervalMs||300000;
 fs.mkdirSync(dir,{recursive:true});
 const m={appends:0,recoveries:0,compactions:0,rejectedSnapshots:0,rotations:0,lastSequence:0,lastCompactionAt:null,lastCompactionDurationMs:null};
 let lastCompact=Date.now(),cachedState=null,cachedFingerprint=null,snapshotSequence=null;
 function locked(fn){const start=Date.now();let fd,token;while(fd===undefined){token=crypto.randomUUID();try{fd=fs.openSync(lock,'wx',0o600);fs.writeFileSync(fd,json({pid:process.pid,token,at:Date.now()}));fs.fsyncSync(fd);}catch(e){if(fd!==undefined){try{fs.closeSync(fd);}catch{}fd=undefined;}if(e.code!=='EEXIST')throw e;try{const x=JSON.parse(fs.readFileSync(lock,'utf8'));if(Date.now()-x.at>30000&&!alive(x.pid))fs.unlinkSync(lock);}catch(x){if(x.code==='ENOENT')continue;try{if(Date.now()-fs.statSync(lock).mtimeMs>30000)fs.unlinkSync(lock);}catch{}}if(Date.now()-start>=(o.lockTimeoutMs||10000))throw Error('wal_lock_timeout');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,5);}}
 try{return fn();}finally{try{fs.closeSync(fd);}catch{}try{if(JSON.parse(fs.readFileSync(lock,'utf8')).token===token)fs.unlinkSync(lock);}catch{}}}
 function segments(){return fs.readdirSync(dir).filter(n=>n.startsWith(base+'.segment-')&&n.endsWith('.jsonl')).sort().map(n=>path.join(dir,n));}
 function readSnap(){for(const p of [snap,prev]){if(!fs.existsSync(p))continue;try{const x=JSON.parse(fs.readFileSync(p,'utf8')),body={version:x.version,sequence:x.sequence,records:x.records};if(x.version!==VERSION||!Number.isSafeInteger(x.sequence)||!Array.isArray(x.records)||x.checksum!==hash(body))throw Error('checksum');return {sequence:x.sequence,records:x.records};}catch{m.rejectedSnapshots++;}}return {sequence:0,records:[]};}
 function readLog(p,state,isActive){if(!fs.existsSync(p))return;const b=fs.readFileSync(p),nl=b.lastIndexOf(10),valid=nl<0?Buffer.alloc(0):b.subarray(0,nl+1);if(isActive&&valid.length!==b.length){const fd=fs.openSync(p,'r+');try{fs.ftruncateSync(fd,valid.length);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}
 for(const [i,line] of valid.toString('utf8').split('\n').entries()){if(!line)continue;if(Buffer.byteLength(line)>MAX_LINE)throw Error('wal_record_too_large_'+(i+1));let r;try{r=JSON.parse(line);}catch{throw Error('wal_corrupt_record_'+(i+1));}const body={sequence:r.sequence,event:r.event};if(!Number.isSafeInteger(r.sequence)||r.sequence<1||r.checksum!==hash(body)||!r.event||typeof r.event!=='object')throw Error('wal_integrity_invalid_'+(i+1));if(r.sequence>state.sequence){if(r.sequence!==state.sequence+1)throw Error('wal_sequence_gap_'+r.sequence);state.records.push(r.event);state.sequence=r.sequence;}}}
 function recover0(){const s=readSnap(),state={sequence:s.sequence,records:s.records.slice()};snapshotSequence=s.sequence;for(const p of segments())readLog(p,state,false);readLog(file,state,true);m.recoveries++;m.lastSequence=state.sequence;return state;}function fingerprint(){return [...segments(),file,snap,prev].map(p=>{try{const st=fs.statSync(p,{bigint:true});return p+':'+st.dev+':'+st.ino+':'+st.size+':'+st.mtimeNs+':'+st.ctimeNs;}catch(e){if(e.code==='ENOENT')return p+':missing';throw e;}}).join('|');}function recoverCached(){const stamp=fingerprint();if(cachedState&&stamp===cachedFingerprint)return cachedState;const state=recover0();cachedState=state;cachedFingerprint=fingerprint();return cachedState;}
 function rotate(state){const start=Date.now(),body={version:VERSION,sequence:state.sequence,records:state.records},envelope={...body,checksum:hash(body)},data=json(envelope)+'\n';atomic(snap,data);atomic(prev,data);snapshotSequence=state.sequence;if(fs.existsSync(file)&&fs.statSync(file).size){const first=JSON.parse(fs.readFileSync(file,'utf8').split('\n')[0]).sequence;fs.renameSync(file,file+'.segment-'+String(first).padStart(16,'0')+'-'+String(state.sequence).padStart(16,'0')+'.jsonl');const fd=fs.openSync(file,'wx',0o600);try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}syncDir(dir);m.rotations++;}else if(!fs.existsSync(file)){const fd=fs.openSync(file,'wx',0o600);fs.closeSync(fd);}const old=segments();while(old.length>maxSegments)fs.unlinkSync(old.shift());syncDir(dir);m.compactions++;m.lastSequence=state.sequence;m.lastCompactionAt=Date.now();m.lastCompactionDurationMs=m.lastCompactionAt-start;lastCompact=m.lastCompactionAt;return {sequence:state.sequence,records:state.records.length,retainedSegments:segments().length,durationMs:m.lastCompactionDurationMs};}
 function appendWith(factory){if(typeof factory!=='function')throw new TypeError('wal_append_factory_required');return locked(()=>{const s=recoverCached(),seq=s.sequence+1,recordsView=new Proxy(s.records,{set(){throw new TypeError('wal_records_read_only');},deleteProperty(){throw new TypeError('wal_records_read_only');},defineProperty(){throw new TypeError('wal_records_read_only');}}),event=factory({sequence:seq,records:recordsView});if(!event||typeof event!=='object'||Array.isArray(event))throw new TypeError('wal_event_required');const body={sequence:seq,event},row={...body,checksum:hash(body)},line=json(row)+'\n';if(Buffer.byteLength(line)>MAX_LINE)throw Error('wal_record_too_large');const fd=fs.openSync(file,'a',0o600);try{fs.writeSync(fd,line);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}s.records.push(event);s.sequence=seq;m.appends++;m.lastSequence=seq;const size=fs.existsSync(file)?fs.statSync(file).size:0;if(size>=maxBytes||seq-snapshotSequence>=maxCount||(lastCompact&&Date.now()-lastCompact>=interval))rotate(s);cachedState=s;cachedFingerprint=fingerprint();return {sequence:seq,event};});}function append(event){return appendWith(()=>event).sequence;}
 function recover(){return locked(()=>{const state=recover0();cachedState={sequence:state.sequence,records:state.records.slice()};cachedFingerprint=fingerprint();return state;});}
 function previewCompact(){
  // Read-only projection: deliberately does not acquire the writer lock, repair a torn tail,
  // update metrics, create files, or rotate segments.
  function readSnapshotPreview(){
   for(const p of [snap,prev]){
    if(!fs.existsSync(p))continue;
    try{const x=JSON.parse(fs.readFileSync(p,'utf8')),body={version:x.version,sequence:x.sequence,records:x.records};if(x.version!==VERSION||!Number.isSafeInteger(x.sequence)||!Array.isArray(x.records)||x.checksum!==hash(body))continue;return {sequence:x.sequence,records:x.records};}catch{}
   }
   return {sequence:0,records:[]};
  }
  function readLogPreview(p,state,isActive){
   if(!fs.existsSync(p))return 0;
   const bytes=fs.readFileSync(p),lastNewline=bytes.lastIndexOf(10),valid=isActive?(lastNewline<0?Buffer.alloc(0):bytes.subarray(0,lastNewline+1)):(lastNewline<0?Buffer.alloc(0):bytes.subarray(0,lastNewline+1));
   for(const [i,line] of valid.toString('utf8').split('\n').entries()){
    if(!line)continue;
    if(Buffer.byteLength(line)>MAX_LINE)throw Error('wal_record_too_large_'+(i+1));
    let r;try{r=JSON.parse(line);}catch{throw Error('wal_corrupt_record_'+(i+1));}
    const body={sequence:r.sequence,event:r.event};
    if(!Number.isSafeInteger(r.sequence)||r.sequence<1||r.checksum!==hash(body)||!r.event||typeof r.event!=='object')throw Error('wal_integrity_invalid_'+(i+1));
    if(r.sequence>state.sequence){if(r.sequence!==state.sequence+1)throw Error('wal_sequence_gap_'+r.sequence);state.records.push(r.event);state.sequence=r.sequence;}
   }
   return valid.length;
  }
  const state=readSnapshotPreview();
  const priorSegments=segments().map(p=>({path:p,bytes:fs.statSync(p).size}));
  for(const p of priorSegments)readLogPreview(p.path,state,false);
  const activeValidBytes=readLogPreview(file,state,true);
  const candidates=priorSegments.slice();
  if(activeValidBytes>0)candidates.push({path:file,bytes:activeValidBytes});
  const retained=candidates.slice(-maxSegments);
  const envelope={version:VERSION,sequence:state.sequence,records:state.records};
  const snapshotBytes=Buffer.byteLength(json({...envelope,checksum:hash(envelope)})+'\n');
  const activeBytes=fs.existsSync(file)?fs.statSync(file).size:0;
  const segmentBytes=priorSegments.reduce((n,p)=>n+p.bytes,0);
  const currentSnapshotBytes=(fs.existsSync(snap)?fs.statSync(snap).size:0)+(fs.existsSync(prev)?fs.statSync(prev).size:0);
  const currentDiskBytes=activeBytes+segmentBytes+currentSnapshotBytes;
  const projectedSegmentBytes=retained.reduce((n,p)=>n+p.bytes,0);
  const projectedSnapshotBytes=snapshotBytes*2;
  return Object.freeze({
   dryRun:true,zeroMutation:true,filesystemMutation:false,
   sequence:state.sequence,entries:state.records.length,
   activeBytesBefore:activeBytes,segmentBytesBefore:segmentBytes,snapshotBytesBefore:currentSnapshotBytes,diskBytesBefore:currentDiskBytes,
   predictedActiveBytes:0,predictedSegmentBytes:projectedSegmentBytes,predictedSnapshotBytes:projectedSnapshotBytes,
   predictedDiskBytes:projectedSegmentBytes+projectedSnapshotBytes,
   predictedRetainedSegments:retained.length,maxSegments,
   predictedBytesReclaimed:currentDiskBytes-(projectedSegmentBytes+projectedSnapshotBytes)
  });
 }
 function compact(){return locked(()=>{const state=recover0(),result=rotate(state);cachedState={sequence:state.sequence,records:state.records.slice()};cachedFingerprint=fingerprint();return result;});}
 function metrics(){const seg=segments(),bytes=p=>{try{return fs.statSync(p).size;}catch{return 0;}},active=bytes(file),segmentBytes=seg.reduce((n,p)=>n+bytes(p),0),snapshotBytes=bytes(snap)+bytes(prev);return Object.freeze({...m,activeBytes:active,segmentBytes,snapshotBytes,diskBytes:active+segmentBytes+snapshotBytes,retainedSegments:seg.length});}
 return Object.freeze({append,appendWith,recover,previewCompact,compact,metrics,paths:Object.freeze({file,snapshot:snap,previous:prev})});
}
module.exports={createWalCompactor,VERSION};
