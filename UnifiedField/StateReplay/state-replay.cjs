'use strict';
const crypto = require('node:crypto');
const EVENT_SCHEMA='heavenzfire.state-replay.event.v1';
const SNAPSHOT_SCHEMA='heavenzfire.state-replay.snapshot.v1';
const CHECKPOINT_SCHEMA='heavenzfire.state-replay.checkpoint.v1';
const ZERO_HASH='0'.repeat(64);
const HASH_RE=/^[a-f0-9]{64}$/;
const EVENT_KEYS=['artifactRefs','eventHash','eventId','payload','previousHash','schema','sequence','type'];
class ReplayError extends Error { constructor(code,message){super(message);this.name='ReplayError';this.code=code;} }
function fail(code,message){throw new ReplayError(code,message);}
function canonicalize(value,seen=new Set()){
  if(value===null||typeof value==='string'||typeof value==='boolean')return value;
  if(typeof value==='number'){if(!Number.isFinite(value))fail('INVALID_STATE','Non-finite numbers are not replay-safe');return Object.is(value,-0)?0:value;}
  if(typeof value!=='object')fail('INVALID_STATE','State must contain only JSON values');
  if(seen.has(value))fail('INVALID_STATE','Circular state is not replay-safe');
  seen.add(value);let result;
  if(Array.isArray(value)){
    const keys=Reflect.ownKeys(value).filter(key=>key!=='length');
    if(keys.some(key=>typeof key!=='string'||!/^(0|[1-9][0-9]*)$/.test(key)||Number(key)>=value.length))fail('INVALID_STATE','Arrays cannot contain custom properties');
    result=[];
    for(let i=0;i<value.length;i++){
      if(!Object.prototype.hasOwnProperty.call(value,i))fail('INVALID_STATE','Sparse arrays are not replay-safe');
      const descriptor=Object.getOwnPropertyDescriptor(value,String(i));
      if(!descriptor||!descriptor.enumerable||!Object.prototype.hasOwnProperty.call(descriptor,'value'))fail('INVALID_STATE','Array accessors are not replay-safe');
      result.push(canonicalize(descriptor.value,seen));
    }
  }else{
    const proto=Object.getPrototypeOf(value);
    if(proto!==Object.prototype&&proto!==null)fail('INVALID_STATE','State objects must be plain objects');
    if(Reflect.ownKeys(value).some(key=>typeof key!=='string'))fail('INVALID_STATE','Symbol keys are not replay-safe');
    result={};
    for(const key of Object.keys(value).sort()){
      if(['__proto__','prototype','constructor'].includes(key))fail('INVALID_STATE','Forbidden object key: '+key);
      const descriptor=Object.getOwnPropertyDescriptor(value,key);
      if(!descriptor||!descriptor.enumerable||!Object.prototype.hasOwnProperty.call(descriptor,'value'))fail('INVALID_STATE','Object accessors are not replay-safe');
      if(descriptor.value===undefined)fail('INVALID_STATE','Undefined values are not replay-safe');
      result[key]=canonicalize(descriptor.value,seen);
    }
  }
  seen.delete(value);return result;
}
function canonicalJSON(value){return JSON.stringify(canonicalize(value));}
function sha256(value){return crypto.createHash('sha256').update(value,'utf8').digest('hex');}
function clone(value){return JSON.parse(canonicalJSON(value));}
function boundedString(value,field,max=160){if(typeof value!=='string'||!value.trim()||value.length>max)fail('INVALID_EVENT',field+' must be a non-empty string of at most '+max+' characters');return value;}
function normalizeArtifactRefs(refs){
  if(refs==null)return [];
  if(!Array.isArray(refs))fail('INVALID_EVENT','artifactRefs must be an array');
  const result=refs.map((ref,index)=>{if(typeof ref!=='string'||!HASH_RE.test(ref))fail('INVALID_EVENT','artifactRefs['+index+'] must be a lowercase SHA-256 digest');return ref;});
  if(new Set(result).size!==result.length)fail('DUPLICATE_ARTIFACT','Duplicate artifact reference');
  return result.sort();
}
function eventBody(event){return {schema:event.schema,sequence:event.sequence,eventId:event.eventId,type:event.type,payload:event.payload,artifactRefs:event.artifactRefs,previousHash:event.previousHash};}
function eventDigest(event){return sha256(canonicalJSON(eventBody(event)));}
function appendEvent(events,input){
  verifyEvents(events);
  if(!input||typeof input!=='object'||Array.isArray(input))fail('INVALID_EVENT','Event input must be an object');
  const ids=new Set(events.map(event=>event.eventId)),eventId=boundedString(input.eventId,'eventId');
  if(ids.has(eventId))fail('DUPLICATE_EVENT','Duplicate eventId: '+eventId);
  const event={schema:EVENT_SCHEMA,sequence:events.length+1,eventId,type:boundedString(input.type,'type',96),payload:canonicalize(input.payload),artifactRefs:normalizeArtifactRefs(input.artifactRefs),previousHash:events.length?events[events.length-1].eventHash:ZERO_HASH};
  event.eventHash=eventDigest(event);return [...events,event];
}
function verifyEvents(events,options={}){
  if(!Array.isArray(events))fail('INVALID_LOG','Event log must be an array');
  const ids=new Set();let previousHash=ZERO_HASH;
  for(let index=0;index<events.length;index++){
    const event=events[index],label='event at index '+index;
    if(!event||typeof event!=='object'||Array.isArray(event))fail('INVALID_EVENT',label+' must be an object');
    if(Object.keys(event).sort().join('|')!==EVENT_KEYS.join('|'))fail('INVALID_EVENT',label+' has missing or unexpected fields');
    if(event.schema!==EVENT_SCHEMA)fail('SCHEMA_MISMATCH',label+' has an unsupported schema');
    if(event.sequence!==index+1)fail('SEQUENCE_GAP',label+' has an invalid sequence');
    boundedString(event.eventId,'eventId');boundedString(event.type,'type',96);
    if(ids.has(event.eventId))fail('DUPLICATE_EVENT','Duplicate eventId: '+event.eventId);ids.add(event.eventId);
    canonicalize(event.payload);
    const refs=normalizeArtifactRefs(event.artifactRefs);
    if(canonicalJSON(refs)!==canonicalJSON(event.artifactRefs))fail('NON_CANONICAL_EVENT',label+' artifactRefs are not canonical');
    if(event.previousHash!==previousHash)fail('CHAIN_MISMATCH',label+' previousHash does not match');
    if(!HASH_RE.test(event.eventHash||'')||event.eventHash!==eventDigest(event))fail('HASH_MISMATCH',label+' eventHash does not match its contents');
    if(options.artifactResolver!==undefined&&typeof options.artifactResolver!=='function')fail('INVALID_ARTIFACT_RESOLVER','artifactResolver must be a function');
    if(options.artifactResolver)for(const hash of refs){
      let available=false;
      try{available=options.artifactResolver(hash)===true;}catch{available=false;}
      if(!available)fail('MISSING_ARTIFACT','Required artifact unavailable: '+hash);
    }
    previousHash=event.eventHash;
  }
  return {ok:true,count:events.length,headHash:previousHash};
}
function validateReducers(reducers){if(!reducers||typeof reducers!=='object'||Array.isArray(reducers))fail('INVALID_REDUCERS','reducers must be an object');for(const [type,fn] of Object.entries(reducers))if(typeof fn!=='function')fail('INVALID_REDUCERS','Reducer for '+type+' must be a function');}
function applyEvent(state,event,reducers){
  const reducer=reducers[event.type];if(!reducer)fail('UNKNOWN_EVENT_TYPE','No reducer registered for event type: '+event.type);
  let next;try{next=reducer(clone(state),clone(event.payload),clone(event));}catch(error){if(error instanceof ReplayError)throw error;fail('REDUCER_FAILED','Reducer failed for '+event.eventId+': '+error.message);}
  return canonicalize(next);
}
function replay(events,options={}){
  const reducers=options.reducers||{};validateReducers(reducers);
  const verification=verifyEvents(events,{artifactResolver:options.artifactResolver});
  let state=canonicalize(options.initialState===undefined?{}:options.initialState);
  const start=options.fromSequence??0;
  if(!Number.isInteger(start)||start<0||start>events.length)fail('INVALID_SEQUENCE','fromSequence must be between zero and the event count');
  if(start!==0)fail('SNAPSHOT_REQUIRED','Nonzero replay cursors require replayFromSnapshot with a verified snapshot');
  for(let i=0;i<events.length;i++)state=applyEvent(state,events[i],reducers);
  return {state,sequence:verification.count,headHash:verification.headHash,stateHash:sha256(canonicalJSON(state))};
}
function createSnapshot(events,options={}){const r=replay(events,options);return {schema:SNAPSHOT_SCHEMA,sequence:r.sequence,headHash:r.headHash,state:r.state,stateHash:r.stateHash};}
function verifySnapshot(snapshot){
  if(!snapshot||typeof snapshot!=='object'||Array.isArray(snapshot)||snapshot.schema!==SNAPSHOT_SCHEMA)fail('INVALID_SNAPSHOT','Unsupported or missing snapshot schema');
  if(Object.keys(snapshot).sort().join('|')!==['headHash','schema','sequence','state','stateHash'].join('|'))fail('INVALID_SNAPSHOT','Snapshot has missing or unexpected fields');
  if(!Number.isInteger(snapshot.sequence)||snapshot.sequence<0)fail('INVALID_SNAPSHOT','Invalid snapshot sequence');
  if(snapshot.sequence===0&&snapshot.headHash!==ZERO_HASH)fail('INVALID_SNAPSHOT','Empty snapshot must use ZERO_HASH');
  if(snapshot.sequence>0&&!HASH_RE.test(snapshot.headHash||''))fail('INVALID_SNAPSHOT','Invalid snapshot headHash');
  const state=canonicalize(snapshot.state),actual=sha256(canonicalJSON(state));
  if(actual!==snapshot.stateHash)fail('SNAPSHOT_HASH_MISMATCH','Snapshot stateHash does not match state');
  return {ok:true,sequence:snapshot.sequence,headHash:snapshot.headHash,stateHash:actual};
}
function replayFromSnapshot(snapshot,events,options={}){
  verifySnapshot(snapshot);const v=verifyEvents(events,{artifactResolver:options.artifactResolver});
  if(snapshot.sequence>events.length)fail('SNAPSHOT_AHEAD','Snapshot sequence is ahead of the event log');
  const head=snapshot.sequence===0?ZERO_HASH:events[snapshot.sequence-1].eventHash;
  if(snapshot.headHash!==head)fail('SNAPSHOT_DIVERGENCE','Snapshot does not match the event log at its sequence');
  const reducers=options.reducers||{};validateReducers(reducers);let state=canonicalize(snapshot.state);
  for(let i=snapshot.sequence;i<events.length;i++)state=applyEvent(state,events[i],reducers);
  return {state,sequence:v.count,headHash:v.headHash,stateHash:sha256(canonicalJSON(state))};
}
function migrateState(state,fromVersion,toVersion,migrations){
  if(!Number.isInteger(fromVersion)||!Number.isInteger(toVersion)||fromVersion<1||toVersion<fromVersion)fail('INVALID_MIGRATION_RANGE','Migration versions must be positive integers and cannot downgrade');
  let current=canonicalize(state);
  for(let v=fromVersion;v<toVersion;v++){
    const migrate=migrations&&migrations[v+'->'+(v+1)];if(typeof migrate!=='function')fail('MISSING_MIGRATION','Missing migration '+v+'->'+(v+1));
    try{current=canonicalize(migrate(clone(current)));}catch(error){if(error instanceof ReplayError)throw error;fail('MIGRATION_FAILED','Migration '+v+'->'+(v+1)+' failed: '+error.message);}
  }
  return current;
}
function createCheckpoint(snapshot,options={}){
  verifySnapshot(snapshot);const checkpoint={schema:CHECKPOINT_SCHEMA,snapshot:clone(snapshot),signature:null,keyId:null};
  if(options.privateKey){checkpoint.signature=crypto.sign(null,Buffer.from(canonicalJSON(snapshot)),options.privateKey).toString('base64');checkpoint.keyId=boundedString(options.keyId,'keyId');}
  return checkpoint;
}
function verifyCheckpoint(checkpoint,options={}){
  if(!checkpoint||typeof checkpoint!=='object'||Array.isArray(checkpoint)||checkpoint.schema!==CHECKPOINT_SCHEMA)fail('INVALID_CHECKPOINT','Unsupported checkpoint schema');
  if(Object.keys(checkpoint).sort().join('|')!==['keyId','schema','signature','snapshot'].join('|'))fail('INVALID_CHECKPOINT','Checkpoint has missing or unexpected fields');
  verifySnapshot(checkpoint.snapshot);
  if(checkpoint.signature===null&&checkpoint.keyId===null){if(options.requireSignature)fail('SIGNATURE_REQUIRED','A signed checkpoint is required');return {ok:true,signed:false,sequence:checkpoint.snapshot.sequence};}
  if(typeof checkpoint.signature!=='string'||!checkpoint.signature||typeof checkpoint.keyId!=='string'||!checkpoint.keyId)fail('INVALID_CHECKPOINT','Checkpoint signature metadata is incomplete');
  if(!options.publicKey)fail('PUBLIC_KEY_REQUIRED','A public key is required to verify this checkpoint');
  if(!crypto.verify(null,Buffer.from(canonicalJSON(checkpoint.snapshot)),options.publicKey,Buffer.from(checkpoint.signature,'base64')))fail('SIGNATURE_INVALID','Checkpoint signature is invalid');
  return {ok:true,signed:true,keyId:checkpoint.keyId,sequence:checkpoint.snapshot.sequence};
}
module.exports={EVENT_SCHEMA,SNAPSHOT_SCHEMA,CHECKPOINT_SCHEMA,ZERO_HASH,ReplayError,canonicalJSON,appendEvent,verifyEvents,replay,createSnapshot,verifySnapshot,replayFromSnapshot,migrateState,createCheckpoint,verifyCheckpoint};
