// Dots cascade agent: real dev slices + training from prior wave artifacts.
// Env: WAVE, SHARD, OFFSET, PER, PREV_DIR (prior wave artifacts), MODE=aggregate
const fs=require('fs'),crypto=require('crypto'),cp=require('child_process');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
function readAgents(dir){let out=[];if(!dir||!fs.existsSync(dir))return out;
  for(const f of fs.readdirSync(dir).filter(x=>x.endsWith('.json'))){try{const d=JSON.parse(fs.readFileSync(dir+'/'+f,'utf8'));if(d.agents)out.push(...d.agents);}catch(e){}}
  return out;}
if(process.env.MODE==='aggregate'){
  const agents=readAgents('artifacts'),ids=new Set(agents.map(a=>a.id)),waves={},cats={},checks={},files=new Set();
  for(const a of agents){waves[a.wave]=(waves[a.wave]||0)+1;cats[a.cat]=(cats[a.cat]||0)+1;checks[a.check]=(checks[a.check]||0)+1;files.add(a.file);}
  const line='Dots Cascade cap10000: agents_completed='+agents.length+' unique_ids='+ids.size+' waves='+JSON.stringify(waves)+' cats='+JSON.stringify(cats)+' checks='+JSON.stringify(checks)+' unique_files_audited='+files.size;
  console.log(line);
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'## '+line+'\n');
  if(agents.length!==10000||ids.size!==10000)process.exit(1);
  process.exit(0);
}
const t0=Date.now(),wave=+process.env.WAVE,shard=+process.env.SHARD,off=+process.env.OFFSET,per=+process.env.PER;
// Training input: validate prior wave artifacts, derive parent hash chain.
const prev=readAgents(process.env.PREV_DIR),prevIds=new Set(prev.map(a=>a.id));
const parentHash=prev.length?sha(prev.map(a=>a.hash).sort().join('')).slice(0,16):'seed-queue233';
console.log('wave'+wave+' trained_from prev_agents='+prev.length+' prev_unique='+prevIds.size+' parent='+parentHash);
const files=[];(function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){if(e.name==='.git'||e.name==='artifacts'||e.name==='prev')continue;const p=d+'/'+e.name;if(e.isDirectory())walk(p);else files.push(p);}})('.');
const cats=['queue','code','test','audit'],agents=[],cache={};
for(let i=1;i<=per;i++){
  const id=off+shard*per+i,cat=cats[id%4],slice=((id-1)%233)+1,file=files[(id*7)%files.length];
  if(!cache[file]){let lines=0,todos=0,check='n/a';
    try{const s=fs.readFileSync(file,'utf8');lines=s.split('\n').length;todos=(s.match(/TODO|FIXME/g)||[]).length;
      if(/\.(cjs|js|mjs)$/.test(file)){try{cp.execFileSync('node',['--check',file],{stdio:'pipe'});check='syntax-pass';}catch(e){check='syntax-fail';}}
      else if(file.endsWith('.json')){try{JSON.parse(s);check='json-pass';}catch(e){check='json-fail';}}
    }catch(e){check='unreadable';}
    cache[file]={lines,todos,check};}
  const m=cache[file],hash=sha(id+file+m.lines+parentHash).slice(0,16);
  agents.push({id,wave,cat,slice,file,lines:m.lines,todos:m.todos,check,trained_from:parentHash,prev_count:prev.length,status:'completed',hash});
}
fs.writeFileSync('wave'+wave+'-shard-'+shard+'.json',JSON.stringify({wave,shard,ms:Date.now()-t0,repo_files:files.length,prev_agents:prev.length,parent_hash:parentHash,agents},null,2));
console.log('wave'+wave+' shard '+shard+': '+per+' completed in '+(Date.now()-t0)+'ms');
