'use strict';
const crypto=require('node:crypto');
const HASH_RE=/^[a-f0-9]{64}$/;
const COMMIT_RE=/^[a-f0-9]{40}$/;
const REQUIRED_GATES=['consensus','inferenceThroughput','swarmLifecycle','controlCharacters','tests'];
function stable(v){if(Array.isArray(v))return'['+v.map(stable).join(',')+']';if(v&&typeof v==='object')return'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';return JSON.stringify(v);}
function digest(v){return crypto.createHash('sha256').update(stable(v),'utf8').digest('hex');}
function gate(name,metric,passed,gap=false){return{name,status:gap?'gap':passed?'pass':'fail',metric:gap?null:metric};}
function validSwarmMetric(m){return!!m&&typeof m==='object'&&m.completedAgents===10000&&m.uniqueAgents===10000&&m.waves===6&&m.shards===120&&HASH_RE.test(m.launchReceiptSha256||'')&&HASH_RE.test(m.cascadeProofSha256||'');}
function createReceiptEnvelope(input){
 if(!input||typeof input!=='object')throw new TypeError('receipt envelope input is required');
 const{commitSha,environment,testGroups,timestamp,runnerId}=input;
 if(typeof commitSha!=='string'||!COMMIT_RE.test(commitSha))throw new TypeError('commitSha must be 40 lowercase hexadecimal characters');
 if(!environment||typeof environment!=='object'||Array.isArray(environment))throw new TypeError('environment must be an object');
 if(!Array.isArray(testGroups)||!testGroups.length)throw new TypeError('testGroups must be a non-empty array');
 if(typeof timestamp!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(timestamp)||new Date(timestamp).toISOString()!==timestamp)throw new TypeError('timestamp must be canonical UTC ISO-8601');
 if(typeof runnerId!=='string'||!runnerId.trim()||runnerId.length>128||/[\u0000-\u001f\u007f]/.test(runnerId))throw new TypeError('runnerId is invalid');
 const ratio=input.consensusRatio,throughput=input.inferenceThroughput,swarmStatus=input.swarmLifecycleStatus,swarmMetric=input.swarmLifecycleMetric,controls=input.controlCharacters,passed=input.testsPassed,failed=input.testsFailed;
 const gates=[
  gate('consensus',ratio,Number.isFinite(ratio)&&ratio>=.67),
  gate('inferenceThroughput',throughput,Number.isFinite(throughput)&&throughput>0,throughput===0),
  gate('swarmLifecycle',swarmMetric,swarmStatus==='PASS'&&validSwarmMetric(swarmMetric),swarmStatus==='GAP'&&swarmMetric===null),
  gate('controlCharacters',controls,Number.isSafeInteger(controls)&&controls===0),
  gate('tests',{passed,failed},Number.isSafeInteger(passed)&&passed>0&&Number.isSafeInteger(failed)&&failed===0)
 ];
 return Object.freeze({commitSha,envFingerprint:digest(environment),testSuiteHash:digest(testGroups),gates,timestamp,runnerId});
}
function verifyReceiptEnvelope(envelope,options={}){
 const reasons=[];
 if(!envelope||typeof envelope!=='object'||Array.isArray(envelope))return{valid:false,offlineEligible:false,reasons:['envelope_missing_or_invalid']};
 const keys=Object.keys(envelope).sort(),expected=['commitSha','envFingerprint','gates','runnerId','testSuiteHash','timestamp'].sort();
 if(stable(keys)!==stable(expected))reasons.push('envelope_fields_invalid');
 if(typeof envelope.commitSha!=='string'||!COMMIT_RE.test(envelope.commitSha))reasons.push('commit_sha_invalid');
 if(typeof envelope.envFingerprint!=='string'||!HASH_RE.test(envelope.envFingerprint))reasons.push('environment_fingerprint_invalid');
 if(typeof envelope.testSuiteHash!=='string'||!HASH_RE.test(envelope.testSuiteHash))reasons.push('test_suite_hash_invalid');
 if(typeof envelope.runnerId!=='string'||!envelope.runnerId.trim()||envelope.runnerId.length>128||/[\u0000-\u001f\u007f]/.test(envelope.runnerId))reasons.push('runner_id_invalid');
 const timestampMs=typeof envelope.timestamp==='string'?Date.parse(envelope.timestamp):NaN;
 if(!Number.isFinite(timestampMs)||new Date(timestampMs).toISOString()!==envelope.timestamp)reasons.push('timestamp_invalid');
 if(options.expectedCommitSha&&envelope.commitSha!==options.expectedCommitSha)reasons.push('commit_mismatch');
 if(options.environment&&envelope.envFingerprint!==digest(options.environment))reasons.push('environment_fingerprint_mismatch');
 if(options.testGroups&&envelope.testSuiteHash!==digest(options.testGroups))reasons.push('test_suite_hash_mismatch');
 const gates=Array.isArray(envelope.gates)?envelope.gates:[],names=gates.map(x=>x&&x.name);
 if(gates.length!==REQUIRED_GATES.length||REQUIRED_GATES.some(n=>!names.includes(n))||new Set(names).size!==names.length)reasons.push('required_gate_missing_or_duplicate');
 for(const item of gates){
  if(!item||typeof item!=='object'||!['pass','fail','gap'].includes(item.status)){reasons.push('gate_shape_invalid');continue;}
  if(item.status==='gap'){if(!['inferenceThroughput','swarmLifecycle'].includes(item.name)||item.metric!==null)reasons.push('gate_shape_invalid');else reasons.push('gate_gap:'+item.name);continue;}
  let passed=false;
  if(item.name==='consensus')passed=Number.isFinite(item.metric)&&item.metric>=.67;
  else if(item.name==='inferenceThroughput')passed=Number.isFinite(item.metric)&&item.metric>0;
  else if(item.name==='swarmLifecycle')passed=validSwarmMetric(item.metric);
  else if(item.name==='controlCharacters')passed=Number.isSafeInteger(item.metric)&&item.metric===0;
  else if(item.name==='tests')passed=!!item.metric&&Number.isSafeInteger(item.metric.passed)&&item.metric.passed>0&&Number.isSafeInteger(item.metric.failed)&&item.metric.failed===0;
  else reasons.push('unknown_gate');
  if(item.status!==(passed?'pass':'fail'))reasons.push('gate_status_metric_mismatch:'+item.name);
  if(!passed||item.status!=='pass')reasons.push('gate_not_green:'+item.name);
 }
 const now=Number.isFinite(options.now)?options.now:Date.now(),ageMs=now-timestampMs;
 if(!Number.isFinite(timestampMs)||ageMs<0)reasons.push('timestamp_in_future');else if(ageMs>=24*60*60*1000)reasons.push('receipt_expired');
 if(options.signatureVerified!==true)reasons.push('signature_not_verified');
 return{valid:!reasons.some(r=>!r.startsWith('gate_not_green:')&&r!=='receipt_expired'&&r!=='timestamp_in_future'&&r!=='signature_not_verified'),offlineEligible:reasons.length===0,ageMs:Number.isFinite(ageMs)?ageMs:null,reasons};
}
module.exports={createReceiptEnvelope,verifyReceiptEnvelope,stable,digest,REQUIRED_GATES};
