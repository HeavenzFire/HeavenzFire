import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {ALLOW,ABSTAIN,DENY,MemoryReplayStore,evaluateMessage,sha256,activateTab,createIndexedDbReplayStore} from "../worker.mjs";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const sender={id:"sophia-test-extension",frameId:0,tab:{id:9},url:"https://example.invalid/"},now=1800000000;
async function message(overrides={}){
 const payload={subject:"local-user",action:"inspect",object:"tab"};
 return {type:"HF_GATE_EVALUATE",schema_version:"1.0",subject:"local-user",action:"inspect",payload,
 payload_sha256:await sha256(payload),evidence_sha256:await sha256(payload),nonce:"n-1",sequence:1,issued_at:now-1,expires_at:now+30,
 attestation_ref:"fixture-root",provenance:"fixture-provenance",signature:"fixture-signature",algorithm:"HMAC-SHA256-fixture",
 decision:1,reason:"verified_positive_proof",policy_version:"p1",cell_id:"sophia-cell",scale:1,conflict:false,verified_violation:false,...overrides};
}
test("Manifest V3 uses ephemeral worker and least privilege",()=>{
 const m=JSON.parse(fs.readFileSync(path.join(root,"manifest.json"),"utf8"));
 assert.equal(m.manifest_version,3);assert.equal(m.background.service_worker,"worker.mjs");assert.equal(m.background.type,"module");
 assert.deepEqual(m.permissions.sort(),["activeTab","scripting"].sort());assert.equal(m.host_permissions,undefined);
 assert.match(m.content_security_policy.extension_pages,/script-src 'self'; object-src 'self'/);assert.equal(m.background.persistent,undefined);
});
test("extension source has no telemetry, network egress or remote code",()=>{
 for(const f of ["worker.mjs","content.js"]){const s=fs.readFileSync(path.join(root,f),"utf8");
  assert.doesNotMatch(s,/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts/);
  assert.doesNotMatch(s,/https?:\/\//);assert.doesNotMatch(s,/\beval\s*\(|new Function\s*\(/);
  assert.doesNotMatch(s,/google-analytics|segment\.com|sentry\.io|datadog/);}
});
test("IndexedDB upgrade initializes persistent sequence state",()=>{
 const src=fs.readFileSync(path.join(root,"worker.mjs"),"utf8");
 assert.match(src,/open\.transaction\.objectStore\("state"\)\.put/);
});
test("verifier fixture can ALLOW only through injected test seam",async()=>{
 assert.equal((await evaluateMessage(await message(),sender,new MemoryReplayStore(),async()=>true,now)).decision,ALLOW);
});
test("production default verifier abstains",async()=>{
 assert.equal((await evaluateMessage(await message(),sender,new MemoryReplayStore(),undefined,now)).decision,ABSTAIN);
});
test("malformed, stale, conflict and unknown sender never allow",async()=>{
 const cases=[[{type:"wrong"},sender],[await message({conflict:true}),sender],[await message({expires_at:now-1}),sender],
 [await message(),{id:"other",frameId:0,tab:{id:1}}],[await message({sequence:"1"}),sender],
 [await message({verified_violation:"false"}),sender]];
 for(const [m,s] of cases)assert.notEqual((await evaluateMessage(m,s,new MemoryReplayStore(),async()=>true,now)).decision,ALLOW);
});
test("payload tampering denies",async()=>{
 assert.equal((await evaluateMessage(await message({payload:{action:"exfiltrate"}}),sender,new MemoryReplayStore(),async()=>true,now)).decision,DENY);
});
test("replay is denied and state survives worker reconstruction",async()=>{
 const state={sequence:0,nonces:new Set()};
 const first=await evaluateMessage(await message(),sender,new MemoryReplayStore(state),async()=>true,now);
 const restarted=await evaluateMessage(await message(),sender,new MemoryReplayStore(state),async()=>true,now);
 assert.equal(first.decision,ALLOW);assert.equal(restarted.decision,DENY);
});
test("attestation exception and non-boolean truthy result abstain",async()=>{
 const one=await evaluateMessage(await message(),sender,new MemoryReplayStore(),async()=>{throw Error("offline");},now);
 const two=await evaluateMessage(await message(),sender,new MemoryReplayStore(),async()=>"yes",now);
 assert.equal(one.decision,ABSTAIN);assert.equal(two.decision,ABSTAIN);
});
test("sequence gap abstains and duplicate nonce denies",async()=>{
 const state={sequence:0,nonces:new Set()};
 assert.equal((await evaluateMessage(await message({sequence:2}),sender,new MemoryReplayStore(state),async()=>true,now)).decision,ABSTAIN);
 assert.equal((await evaluateMessage(await message({sequence:2}),sender,new MemoryReplayStore(state),async()=>true,now)).decision,DENY);
});
test("abstain cannot be upgraded by retrying the same nonce",async()=>{
 const state={sequence:0,nonces:new Set()};
 const first=await evaluateMessage(await message({conflict:true}),sender,new MemoryReplayStore(state),async()=>true,now);
 const retry=await evaluateMessage(await message({conflict:false}),sender,new MemoryReplayStore(state),async()=>true,now);
 assert.equal(first.decision,ABSTAIN);assert.equal(retry.decision,DENY);
});

test("tab injection abstains when no coordinator proof is available",async()=>{
 let calls=0;
 const result=await activateTab({id:5},async()=>null,new MemoryReplayStore(),undefined,
  {executeScript:async()=>{calls++;}},"sophia-test-extension");
 assert.equal(result.decision,ABSTAIN);assert.equal(calls,0);
});
test("tab injection is reachable only after exact ALLOW",async()=>{
 let calls=0;const current=Date.now()/1000;const proof=await message({issued_at:current-1,expires_at:current+30});
 const result=await activateTab({id:5},async()=>proof,new MemoryReplayStore(),async()=>true,
  {executeScript:async()=>{calls++;}},"sophia-test-extension");
 assert.equal(result.decision,ALLOW);assert.equal(calls,1);
});

test("coordinator transport contract is strict, hash-bound and design-only",()=>{
 const schema=JSON.parse(fs.readFileSync(path.join(root,"coordinator-protocol.schema.json"),"utf8"));
 assert.equal(schema.additionalProperties,false);
 assert.ok(schema.required.includes("nonce")&&schema.required.includes("sequence"));
 assert.ok(schema.required.includes("payload_sha256")&&schema.required.includes("attestation_ref"));
 assert.equal(schema.description.includes("production trust root is not configured"),true);
});

test("signed ternary ALLOW requires a bound signature verifier",async()=>{
 const m=await message();let seen=false;
 const result=await evaluateMessage(m,sender,new MemoryReplayStore(),async x=>{
  seen=true;return x.signature==="fixture-signature"&&x.algorithm==="HMAC-SHA256-fixture"&&
   x.cell_id==="sophia-cell"&&x.scale===1&&x.policy_version==="p1"&&x.evidence_sha256===x.payload_sha256;
 },now);
 assert.equal(seen,true);assert.equal(result.decision,ALLOW);assert.equal(result.cell_id,"sophia-cell");
});
test("verified signed ABSTAIN and DENY remain non-allow",async()=>{
 const a=await evaluateMessage(await message({decision:0}),sender,new MemoryReplayStore(),async()=>true,now);
 const d=await evaluateMessage(await message({decision:-1}),sender,new MemoryReplayStore(),async()=>true,now);
 assert.equal(a.decision,ABSTAIN);assert.equal(d.decision,DENY);
});
test("signed envelope algorithm, scale and policy downgrade abstain",async()=>{
 for(const override of [{algorithm:"unsigned"},{scale:-1},{policy_version:""},{cell_id:""}]){
  const result=await evaluateMessage(await message(override),sender,new MemoryReplayStore(),async()=>true,now);
  assert.equal(result.decision,ABSTAIN);
 }
});

class FakeIndexedDB{
 constructor(){this.stores={state:new Map(),nonces:new Map()};this.initialized=false;}
 open(){
  const req={};queueMicrotask(()=>{
   const db=this;
   const objectStore=name=>({
    get:key=>{const r={};queueMicrotask(()=>{r.result=db.stores[name].get(key);r.onsuccess?.();});return r;},
    add:value=>{if(name==="nonces")db.stores[name].set(value.nonce,value);},
    put:value=>{db.stores[name].set(value.key,value);}
   });
   req.result={close(){},createObjectStore(name){this.stores[name]=new Map();return {put:value=>this.stores[name].set(value.key,value)};},stores:this.stores,transaction:(names,mode)=>({
    objectStore,
    abort(){queueMicrotask(()=>req.tx?.onabort?.());}
   })};
   req.tx=req.result.transaction();
   if(!this.initialized){req.transaction=req.tx;req.onupgradeneeded?.();this.initialized=true;}
   req.onsuccess?.();
  });
  return req;
 }
}
test("IndexedDB replay nonce and sequence survive service-worker store recreation",async()=>{
 const idb=new FakeIndexedDB();
 const first=await createIndexedDbReplayStore(idb).consume("persisted-nonce",1);
 const restarted=await createIndexedDbReplayStore(idb).consume("persisted-nonce",2);
 assert.equal(first,ALLOW);assert.equal(restarted,DENY);
});
test("Sophia local transport source contains no network egress or remote code",()=>{
 const s=fs.readFileSync(path.join(root,"coordinator-transport.mjs"),"utf8");
 assert.doesNotMatch(s,/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/);
 assert.doesNotMatch(s,/https?:\/\//);assert.doesNotMatch(s,/\beval\s*\(|new Function\s*\(/);
});

test("signed gate schema exactly matches worker required message keys",()=>{
 const schema=JSON.parse(fs.readFileSync(path.join(root,"coordinator-protocol.schema.json"),"utf8"));
 const expected=["type","schema_version","subject","action","payload","payload_sha256","evidence_sha256","nonce","sequence",
  "issued_at","expires_at","attestation_ref","provenance","signature","algorithm","decision","reason","policy_version",
  "cell_id","scale","conflict","verified_violation"];
 assert.deepEqual(schema.required.slice().sort(),expected.slice().sort());
 assert.equal(schema.additionalProperties,false);
});
