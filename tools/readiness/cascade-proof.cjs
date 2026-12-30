'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const dir=path.resolve(process.env.HF_CASCADE_SHARDS_DIR||'cascade-shards'),head=process.env.GITHUB_SHA||'';
if(!/^[0-9a-f]{40}$/.test(head))throw new Error('cascade_commit_sha_invalid');
const waves=[{wave:1,per:25,offset:0,prev:0},{wave:2,per:25,offset:500,prev:500},{wave:3,per:50,offset:1000,prev:500},{wave:4,per:100,offset:2000,prev:1000},{wave:5,per:200,offset:4000,prev:2000},{wave:6,per:100,offset:8000,prev:4000}];
const agents=[],shards=[],missingShards=[],invalidShards=[],invalidAgents=[];
for(const spec of waves){
  const prefix='wave'+spec.wave+'-shard-';
  let names=[];try{names=fs.readdirSync(dir).filter(n=>n.startsWith(prefix)&&n.endsWith('.json'));}catch{}
  const present=new Set(names),expectedNames=new Set(Array.from({length:20},(_,shard)=>prefix+shard+'.json'));
  for(const name of names)if(!expectedNames.has(name))invalidShards.push('wave'+spec.wave+':unexpected:'+name.slice(prefix.length,-5));
  for(let shard=0;shard<20;shard++){
    const name=prefix+shard+'.json';
    if(!present.has(name)){missingShards.push('wave'+spec.wave+':shard'+shard);continue;}
    try{
      const row=JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
      const expectedStart=spec.offset+shard*spec.per+1;
      const valid=row.wave===spec.wave&&row.shard===shard&&row.prev_agents===spec.prev&&
        typeof row.parent_hash==='string'&&row.parent_hash.length>0&&Array.isArray(row.agents)&&row.agents.length===spec.per&&
        row.agents.every((a,i)=>{
          const item=a&&typeof a==='object'?a:{};
          const expectedCheck=/\.(cjs|js|mjs)$/.test(item.file||'')?'syntax-pass':String(item.file||'').endsWith('.json')?'json-pass':'n/a';
          const expectedHash=crypto.createHash('sha256').update(String(item.id)+String(item.file)+String(item.lines)+String(row.parent_hash)+String(item.role)).digest('hex').slice(0,16);
          const ok=item.status==='completed'&&item.wave===spec.wave&&item.id===expectedStart+i&&
            typeof item.file==='string'&&item.file.length>0&&Number.isSafeInteger(item.lines)&&item.lines>=0&&
            Number.isSafeInteger(item.todos)&&item.todos>=0&&typeof item.role==='string'&&item.role.length>0&&
            item.trained_from===row.parent_hash&&item.hash===expectedHash&&item.check===expectedCheck;
          if(!ok)invalidAgents.push('wave'+spec.wave+':shard'+shard+':agent'+(expectedStart+i));
          return ok;
        });
      if(!valid){invalidShards.push('wave'+spec.wave+':shard'+shard);continue;}
      shards.push({wave:spec.wave,shard,agents:row.agents.length,prev_agents:row.prev_agents});
      agents.push(...row.agents);
    }catch{invalidShards.push('wave'+spec.wave+':shard'+shard);}
  }
}
const ids=agents.map(a=>a.id),uniqueAgents=new Set(ids).size;
const complete=missingShards.length===0&&invalidShards.length===0&&invalidAgents.length===0&&agents.length===10000&&uniqueAgents===10000&&shards.length===120;
const canonicalize=value=>Array.isArray(value)?'['+value.map(canonicalize).join(',')+']':value&&typeof value==='object'?'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonicalize(value[k])).join(',')+'}':JSON.stringify(value);
const body={schema:'heavenzfire.cascade-proof.v2',status:complete?'PASS':'GAP',commitSha:head,executionKind:'logical_shard_file_audit_not_agent_execution',expectedLogicalRecords:10000,logicalRecordsValidated:agents.length,uniqueLogicalRecords:uniqueAgents,waves:6,shards:shards.length,expectedShards:120,shardEvidence:shards,missingShards,invalidShards,invalidAgents,allRecordsValid:complete,liveModelInference:false,independentWorkerExecutionVerified:false,generatedAt:new Date().toISOString()};
const pair=crypto.generateKeyPairSync('ed25519'),canonical=canonicalize(body),signature=crypto.sign(null,Buffer.from(canonical),pair.privateKey).toString('base64'),publicKey=pair.publicKey.export({type:'spki',format:'pem'}).toString(),verified=crypto.verify(null,Buffer.from(canonical),pair.publicKey,Buffer.from(signature,'base64'));
if(!verified)throw new Error('cascade_signature_invalid');
const output=path.resolve(process.env.HF_CASCADE_PROOF_OUT||'cascade-proof.json');
fs.mkdirSync(path.dirname(output),{recursive:true});
fs.writeFileSync(output,JSON.stringify({...body,signing:{algorithm:'Ed25519',publicKey,signature,verified,trustLevel:'ephemeral_self_signed_integrity_only',independentIdentityVerified:false}},null,2)+'\n');
console.log(JSON.stringify({status:body.status,commitSha:head,logicalRecordsValidated:agents.length,uniqueLogicalRecords:uniqueAgents,waves:6,shards:shards.length,expectedShards:120,missingShards:missingShards.length,invalidShards:invalidShards.length,invalidAgents:invalidAgents.length,signatureVerified:verified,executionKind:'logical_shard_file_audit_not_agent_execution'}));
if(!complete)process.exitCode=1;
