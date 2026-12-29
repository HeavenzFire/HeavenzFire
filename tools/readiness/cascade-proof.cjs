'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const dir=path.resolve(process.env.HF_CASCADE_SHARDS_DIR||'cascade-shards'),head=process.env.GITHUB_SHA||'';
if(!/^[0-9a-f]{40}$/.test(head))throw new Error('cascade_commit_sha_invalid');
const waves=[{wave:1,per:25,offset:0,prev:0},{wave:2,per:25,offset:500,prev:500},{wave:3,per:50,offset:1000,prev:500},{wave:4,per:100,offset:2000,prev:1000},{wave:5,per:200,offset:4000,prev:2000},{wave:6,per:100,offset:8000,prev:4000}];
const agents=[],shards=[];
for(const spec of waves){
  const prefix='wave'+spec.wave+'-shard-';
  const files=fs.readdirSync(dir).filter(n=>n.startsWith(prefix)&&n.endsWith('.json')).sort();
  if(files.length!==20)throw new Error('cascade_wave'+spec.wave+'_shards_incomplete');
  for(const name of files){
    const shard=Number(name.slice(prefix.length,-5));
    if(!Number.isInteger(shard)||shard<0||shard>19)throw new Error('cascade_shard_filename_invalid');
    const row=JSON.parse(fs.readFileSync(path.join(dir,name),'utf8')),expectedStart=spec.offset+shard*spec.per+1;
    if(row.wave!==spec.wave||row.shard!==shard||row.prev_agents!==spec.prev||!Array.isArray(row.agents)||row.agents.length!==spec.per||row.agents.some((a,i)=>a.status!=='completed'||a.wave!==spec.wave||a.id!==expectedStart+i))throw new Error('cascade_shard_contract_invalid');
    shards.push({wave:spec.wave,shard,agents:row.agents.length,prev_agents:row.prev_agents});
    agents.push(...row.agents);
  }
}
const ids=agents.map(a=>a.id);if(agents.length!==10000||new Set(ids).size!==10000)throw new Error('cascade_exact_count_invalid');
const body={schema:'heavenzfire.cascade-proof.v1',commitSha:head,agentsCompleted:agents.length,uniqueAgents:new Set(ids).size,waves:6,shards:120,shardEvidence:shards,allCompleted:true,generatedAt:new Date().toISOString()};
const canonicalize=value=>Array.isArray(value)?'['+value.map(canonicalize).join(',')+']':value&&typeof value==='object'?'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonicalize(value[k])).join(',')+'}':JSON.stringify(value);
const pair=crypto.generateKeyPairSync('ed25519'),canonical=canonicalize(body),signature=crypto.sign(null,Buffer.from(canonical),pair.privateKey).toString('base64'),publicKey=pair.publicKey.export({type:'spki',format:'pem'}).toString(),verified=crypto.verify(null,Buffer.from(canonical),pair.publicKey,Buffer.from(signature,'base64'));
if(!verified)throw new Error('cascade_signature_invalid');
fs.writeFileSync(path.resolve(process.env.HF_CASCADE_PROOF_OUT||'cascade-proof.json'),JSON.stringify({...body,signing:{algorithm:'Ed25519',publicKey,signature,verified}},null,2)+'\n');
console.log(JSON.stringify({commitSha:head,agentsCompleted:agents.length,uniqueAgents:new Set(ids).size,waves:6,shards:120,signatureVerified:verified}));
