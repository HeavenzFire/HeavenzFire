'use strict';
const crypto=require('node:crypto'),fs=require('node:fs');
const COMMIT=/^[a-f0-9]{40}$/,HASH=/^[a-f0-9]{64}$/,REQUIRED=['consensus','inferenceThroughput','swarmLifecycle','controlCharacters','tests'],DAY=24*60*60*1000;
const {verifyInferenceEvidence}=require('./inference-evidence.cjs');
const {verifySwarmLifecycleEvidence}=require('./swarm-lifecycle-evidence.cjs');
function canonical(v){if(v===null||typeof v!=='object'){const x=JSON.stringify(v);if(x===undefined)throw new TypeError('non-JSON value');return x;}if(Array.isArray(v))return'['+v.map(canonical).join(',')+']';return'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';}
function sha256(v){return crypto.createHash('sha256').update(canonical(v),'utf8').digest('hex');}
function verifyReceipt(receipt,publicKey,expectedCommit,now=Date.now()){
 const fail=reason=>({ok:false,reason});
 if(!receipt||typeof receipt!=='object'||!receipt.payload)return fail('receipt_shape');
 const p=receipt.payload,e=p.envelope;
 if(receipt.algorithm!=='Ed25519'||typeof receipt.signature!=='string')return fail('signature_shape');
 if(!e||typeof e!=='object'||!COMMIT.test(e.commitSha||'')||e.commitSha!==expectedCommit||!COMMIT.test(expectedCommit||''))return fail('commit_mismatch');
 if(!p.environment||typeof p.environment!=='object'||!Array.isArray(p.testGroups))return fail('evidence_missing');
 if(!HASH.test(e.envFingerprint||'')||sha256(p.environment)!==e.envFingerprint)return fail('environment_fingerprint_mismatch');
 if(!HASH.test(e.testSuiteHash||'')||sha256(p.testGroups)!==e.testSuiteHash)return fail('test_suite_hash_mismatch');
 if(typeof e.runnerId!=='string'||!e.runnerId.trim()||e.runnerId.length>128)return fail('runner_id');
 if(typeof e.timestamp!=='string')return fail('timestamp');
 const timestamp=Date.parse(e.timestamp);if(!Number.isFinite(timestamp)||new Date(timestamp).toISOString()!==e.timestamp)return fail('timestamp');
 const age=now-timestamp;if(age<0||age>=DAY)return fail('receipt_expired_or_future');
 if(!Array.isArray(e.gates)||e.gates.length!==REQUIRED.length)return fail('missing_or_extra_gate');
 const names=e.gates.map(g=>g&&g.name);if(new Set(names).size!==names.length||REQUIRED.some(n=>!names.includes(n)))return fail('missing_or_duplicate_gate');
 try{const sig=Buffer.from(receipt.signature,'base64');if(sig.length!==64||!crypto.verify(null,Buffer.from(canonical(p)),publicKey,sig))return fail('signature_invalid');}catch{return fail('signature_invalid');}
 const gaps=[];
 if(p.schema==='heavenzfire.local-green-receipt.v1'){
  if(p.commit!==e.commitSha||!COMMIT.test(p.tree||''))return fail('commit_tree_binding_mismatch');
  const ie=verifyInferenceEvidence(p.inferenceEvidence,p.commit,p.tree);if(!ie.valid)return fail('inference_evidence_invalid');
  const ig=e.gates.find(x=>x&&x.name==='inferenceThroughput');
  if(!ig||(p.inferenceEvidence.status==='PASS'&&(ig.status!=='pass'||ig.metric!==p.inferenceEvidence.metric))||(p.inferenceEvidence.status==='BLOCKED'&&(ig.status!=='gap'||ig.metric!==null)))return fail('inference_evidence_gate_mismatch');
  const se=verifySwarmLifecycleEvidence(p.swarmLifecycleEvidence,p.commit);if(!se.valid)return fail('swarm_lifecycle_evidence_invalid');
  const sg=e.gates.find(x=>x&&x.name==='swarmLifecycle');
  if(!sg||(p.swarmLifecycleEvidence.status==='PASS'&&(sg.status!=='pass'||canonical(sg.metric)!==canonical(p.swarmLifecycleEvidence.metric)))||(p.swarmLifecycleEvidence.status==='GAP'&&(sg.status!=='gap'||sg.metric!==null)))return fail('swarm_lifecycle_evidence_gate_mismatch');
  if(p.swarmLifecycleEvidence.status==='GAP')gaps.push('gate_gap:swarmLifecycle');
 }
 for(const g of e.gates){
  if(!g||typeof g!=='object')return fail('gate_shape');
  if(g.status==='gap'&&['inferenceThroughput','swarmLifecycle'].includes(g.name)&&g.metric===null){gaps.push('gate_gap:'+g.name);continue;}
  let pass=false;
  if(g.name==='consensus')pass=Number.isFinite(g.metric)&&g.metric>=.67;
  else if(g.name==='inferenceThroughput')pass=Number.isFinite(g.metric)&&g.metric>0;
  else if(g.name==='swarmLifecycle')pass=!!g.metric&&g.metric.completedAgents===10000&&g.metric.uniqueAgents===10000&&g.metric.waves===6&&g.metric.shards===120&&HASH.test(g.metric.launchReceiptSha256||'')&&HASH.test(g.metric.cascadeProofSha256||'');
  else if(g.name==='controlCharacters')pass=Number.isSafeInteger(g.metric)&&g.metric===0;
  else if(g.name==='tests')pass=!!g.metric&&Number.isSafeInteger(g.metric.passed)&&g.metric.passed>0&&Number.isSafeInteger(g.metric.failed)&&g.metric.failed===0;
  if(g.status!=='pass'||!pass)return fail('gate_failed:'+g.name);
 }
 const uniqueGaps=[...new Set(gaps)];return{ok:true,readiness:uniqueGaps.length?'HOLD':'PASS',offlineEligible:uniqueGaps.length===0,reason:uniqueGaps[0]||null,gapGates:uniqueGaps,commitSha:e.commitSha,ageMs:age};
}
function main(argv){
 if(argv.length!==4||argv[2]!=='--commit'||!COMMIT.test(argv[3])){process.stderr.write('Usage: node verify-receipt.cjs <receipt.json> <public-key.pem> --commit <40hex>\n');return 2;}
 try{const receipt=JSON.parse(fs.readFileSync(argv[0],'utf8')),publicKey=crypto.createPublicKey(fs.readFileSync(argv[1],'utf8')),result=verifyReceipt(receipt,publicKey,argv[3]);if(!result.ok){process.stderr.write(result.reason+'\n');return 1;}process.stdout.write(JSON.stringify(result)+'\n');return 0;}catch(error){process.stderr.write(String(error.message||error)+'\n');return 1;}
}
if(require.main===module)process.exitCode=main(process.argv.slice(2));
module.exports={canonical,sha256,verifyReceipt,main};
