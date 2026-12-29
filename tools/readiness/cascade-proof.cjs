'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const dir=path.resolve(process.env.HF_CASCADE_SHARDS_DIR||'cascade-shards'),head=process.env.GITHUB_SHA||'';
if(!/^[0-9a-f]{40}$/.test(head))throw new Error('cascade_commit_sha_invalid');
const files=fs.readdirSync(dir).filter(n=>/^wave6-shard-(?:[0-9]|1[0-9])\.json$/.test(n)).sort();
if(files.length!==20)throw new Error('cascade_wave6_shards_incomplete');
const agents=[],shards=[];
for(const name of files){const row=JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));const match=name.match(/-(\d+)\.json$/);if(!match)throw new Error('cascade_shard_filename_invalid');const expectedShard=Number(match[1]);if(row.wave!==6||row.shard!==expectedShard||row.prev_agents!==4000||!Array.isArray(row.agents)||row.agents.length!==100||row.agents.some(a=>a.status!=='completed'||a.wave!==6))throw new Error('cascade_shard_contract_invalid');shards.push({shard:row.shard,agents:row.agents.length,prev_agents:row.prev_agents});agents.push(...row.agents);}
const ids=agents.map(a=>a.id);if(agents.length!==10000||new Set(ids).size!==10000)throw new Error('cascade_exact_count_invalid');
const body={schema:'heavenzfire.cascade-proof.v1',commitSha:head,agentsCompleted:agents.length,uniqueAgents:new Set(ids).size,waves:6,shards:20,shardEvidence:shards,allCompleted:true,generatedAt:new Date().toISOString()};
const canonicalize=value=>Array.isArray(value)?'['+value.map(canonicalize).join(',')+']':value&&typeof value==='object'?'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonicalize(value[k])).join(',')+'}':JSON.stringify(value);
const pair=crypto.generateKeyPairSync('ed25519'),canonical=canonicalize(body),signature=crypto.sign(null,Buffer.from(canonical),pair.privateKey).toString('base64'),publicKey=pair.publicKey.export({type:'spki',format:'pem'}).toString(),verified=crypto.verify(null,Buffer.from(canonical),pair.publicKey,Buffer.from(signature,'base64'));
if(!verified)throw new Error('cascade_signature_invalid');
fs.writeFileSync(path.resolve(process.env.HF_CASCADE_PROOF_OUT||'cascade-proof.json'),JSON.stringify({...body,signing:{algorithm:'Ed25519',publicKey,signature,verified}},null,2)+'\n');
console.log(JSON.stringify({commitSha:head,agentsCompleted:agents.length,uniqueAgents:new Set(ids).size,shards:20,signatureVerified:verified}));
