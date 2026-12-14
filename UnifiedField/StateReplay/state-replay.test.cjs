'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {ZERO_HASH,appendEvent,verifyEvents,replay,createSnapshot,verifySnapshot,replayFromSnapshot,migrateState,createCheckpoint,verifyCheckpoint}=require('./state-replay.cjs');
const reducers={
 increment(state,p){state.total=(state.total||0)+p.by;return state;},
 setLabel(state,p){state.label=p.value;return state;},
 addItem(state,p){state.items=[...(state.items||[]),p.value];return state;}
};
function log(){return appendEvent(appendEvent([],{eventId:'e1',type:'increment',payload:{by:2}}),{eventId:'e2',type:'setLabel',payload:{value:'stable'}});}
test('replays identical histories to identical canonical state',()=>{const events=log(),a=replay(events,{reducers,initialState:{total:0}}),b=replay(events,{reducers,initialState:{total:0}});assert.equal(JSON.stringify(a),JSON.stringify(b));assert.equal(a.state.total,2);assert.equal(a.state.label,'stable');assert.equal(a.sequence,2);});
test('chains SHA-256 events and rejects duplicate IDs on append',()=>{const events=log();assert.equal(events[0].previousHash,ZERO_HASH);assert.equal(events[1].previousHash,events[0].eventHash);assert.equal(verifyEvents(events).count,2);assert.throws(()=>appendEvent(events,{eventId:'e1',type:'increment',payload:{by:1}}),{code:'DUPLICATE_EVENT'});});
test('rejects sequence gaps, reorder, tampering, and broken links',()=>{const events=log(),gap=structuredClone(events);gap[1].sequence=4;assert.throws(()=>verifyEvents(gap),{code:'SEQUENCE_GAP'});assert.throws(()=>verifyEvents([events[1],events[0]]),{code:'SEQUENCE_GAP'});const tampered=structuredClone(events);tampered[0].payload.by=9;assert.throws(()=>verifyEvents(tampered),{code:'HASH_MISMATCH'});const broken=structuredClone(events);broken[1].previousHash=ZERO_HASH;assert.throws(()=>verifyEvents(broken),{code:'CHAIN_MISMATCH'});});
test('rejects duplicate IDs in imported logs even if their hashes are recomputed',()=>{const events=log(),duplicate=structuredClone(events);duplicate[1].eventId=duplicate[0].eventId;assert.throws(()=>verifyEvents(duplicate),{code:'DUPLICATE_EVENT'});});
test('rejects extra event fields instead of leaving them outside the integrity hash',()=>{const events=log();events[0].unhashedMetadata='mutable';assert.throws(()=>verifyEvents(events),{code:'INVALID_EVENT'});});
test('rejects forbidden keys, undefined values, and non-finite numbers',()=>{assert.throws(()=>appendEvent([],{eventId:'x',type:'x',payload:{n:NaN}}),{code:'INVALID_STATE'});const unsafe=JSON.parse('{"__proto__":{"polluted":true}}');assert.throws(()=>appendEvent([],{eventId:'x',type:'x',payload:unsafe}),{code:'INVALID_STATE'});assert.throws(()=>appendEvent([],{eventId:'x',type:'x',payload:undefined}),{code:'INVALID_STATE'});});
test('requires reducers and wraps reducer failures',()=>{assert.throws(()=>replay(log(),{reducers:{}}),{code:'UNKNOWN_EVENT_TYPE'});assert.throws(()=>replay(log(),{reducers:{increment(){throw Error('boom');},setLabel:reducers.setLabel}}),{code:'REDUCER_FAILED'});});
test('snapshots bind state to its hash and event head',()=>{const events=log(),snapshot=createSnapshot(events,{reducers,initialState:{total:0}});assert.equal(verifySnapshot(snapshot).sequence,2);const changed=structuredClone(snapshot);changed.state.total=999;assert.throws(()=>verifySnapshot(changed),{code:'SNAPSHOT_HASH_MISMATCH'});});
test('replays only the tail after a verified snapshot',()=>{const first=appendEvent([],{eventId:'e1',type:'increment',payload:{by:2}}),snapshot=createSnapshot(first,{reducers,initialState:{total:0}}),events=appendEvent(first,{eventId:'e2',type:'increment',payload:{by:3}}),restored=replayFromSnapshot(snapshot,events,{reducers});assert.equal(restored.state.total,5);assert.equal(restored.sequence,2);});
test('rejects foreign and ahead-of-log snapshots',()=>{const events=log(),foreign=createSnapshot(appendEvent([],{eventId:'other',type:'increment',payload:{by:1}}),{reducers});assert.throws(()=>replayFromSnapshot(foreign,events,{reducers}),{code:'SNAPSHOT_DIVERGENCE'});const longer=appendEvent(events,{eventId:'e3',type:'increment',payload:{by:1}}),ahead=createSnapshot(longer,{reducers});assert.throws(()=>replayFromSnapshot(ahead,events,{reducers}),{code:'SNAPSHOT_AHEAD'});});
test('fails closed when referenced artifacts are unavailable',()=>{const hash='a'.repeat(64),events=appendEvent([],{eventId:'asset',type:'increment',payload:{by:1},artifactRefs:[hash]});assert.throws(()=>verifyEvents(events,{artifactResolver:()=>false}),{code:'MISSING_ARTIFACT'});assert.equal(verifyEvents(events,{artifactResolver:()=>true}).count,1);});
test('migrates state through explicit forward-only steps',()=>{const result=migrateState({count:4},1,3,{'1->2':s=>({...s,label:'v2'}),'2->3':s=>({...s,count:s.count+1})});assert.deepEqual(result,{count:5,label:'v2'});assert.throws(()=>migrateState({},1,3,{'1->2':s=>s}),{code:'MISSING_MIGRATION'});assert.throws(()=>migrateState({},3,2,{}),{code:'INVALID_MIGRATION_RANGE'});});
test('creates and verifies Ed25519-signed checkpoints',()=>{const keys=crypto.generateKeyPairSync('ed25519'),snapshot=createSnapshot(log(),{reducers,initialState:{total:0}}),checkpoint=createCheckpoint(snapshot,{privateKey:keys.privateKey,keyId:'test-key-1'});assert.equal(verifyCheckpoint(checkpoint,{publicKey:keys.publicKey,requireSignature:true}).signed,true);const altered=structuredClone(checkpoint);altered.snapshot.state.total=500;assert.throws(()=>verifyCheckpoint(altered,{publicKey:keys.publicKey}),{code:'SNAPSHOT_HASH_MISMATCH'});assert.throws(()=>verifyCheckpoint(checkpoint,{requireSignature:true}),{code:'PUBLIC_KEY_REQUIRED'});});
test('reports unsigned checkpoints and enforces required signatures',()=>{const checkpoint=createCheckpoint(createSnapshot([],{reducers}));assert.equal(verifyCheckpoint(checkpoint).signed,false);assert.throws(()=>verifyCheckpoint(checkpoint,{requireSignature:true}),{code:'SIGNATURE_REQUIRED'});});
test('does not mutate caller state or event payloads',()=>{const initial={total:0},events=log(),before=JSON.stringify(events);replay(events,{reducers,initialState:initial});assert.deepEqual(initial,{total:0});assert.equal(JSON.stringify(events),before);});
test('rejects invalid replay cursors',()=>{assert.throws(()=>replay(log(),{reducers,fromSequence:-1}),{code:'INVALID_SEQUENCE'});assert.throws(()=>replay(log(),{reducers,fromSequence:3}),{code:'INVALID_SEQUENCE'});});

test('rejects sparse arrays, custom array properties, and accessor payloads',()=>{
 const sparse=[];sparse.length=1;
 assert.throws(()=>appendEvent([],{eventId:'sparse',type:'x',payload:sparse}),{code:'INVALID_STATE'});
 const custom=[];custom.extra='x';
 assert.throws(()=>appendEvent([],{eventId:'custom',type:'x',payload:custom}),{code:'INVALID_STATE'});
 const accessor={};Object.defineProperty(accessor,'secret',{enumerable:true,get(){return 'unstable';}});
 assert.throws(()=>appendEvent([],{eventId:'getter',type:'x',payload:accessor}),{code:'INVALID_STATE'});
});
test('rejects snapshots with unhashed extension fields',()=>{
 const snapshot=createSnapshot([],{reducers});
 snapshot.unhashedMetadata='mutable';
 assert.throws(()=>verifySnapshot(snapshot),{code:'INVALID_SNAPSHOT'});
});
test('treats artifact resolver exceptions and invalid resolvers as missing evidence',()=>{
 const hash='b'.repeat(64),events=appendEvent([],{eventId:'asset-2',type:'increment',payload:{by:1},artifactRefs:[hash]});
 assert.throws(()=>verifyEvents(events,{artifactResolver:()=>{throw Error('offline');}}),{code:'MISSING_ARTIFACT'});
 assert.throws(()=>verifyEvents(events,{artifactResolver:true}),{code:'INVALID_ARTIFACT_RESOLVER'});
});

test('rejects nonzero replay cursors unless replay is anchored by a verified snapshot',()=>{
 const events=log();
 assert.throws(()=>replay(events,{reducers,initialState:{total:0},fromSequence:1}),{code:'SNAPSHOT_REQUIRED'});
 assert.throws(()=>replay(events,{reducers,initialState:{total:0},fromSequence:2}),{code:'SNAPSHOT_REQUIRED'});
 const prefix=events.slice(0,1),snapshot=createSnapshot(prefix,{reducers,initialState:{total:0}});
 const restored=replayFromSnapshot(snapshot,events,{reducers});
 assert.equal(restored.state.total,2);
 assert.equal(restored.state.label,'stable');
 assert.equal(restored.sequence,2);
});
