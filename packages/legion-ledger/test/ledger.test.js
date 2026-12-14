import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto, randomUUID } from "node:crypto";
globalThis.crypto ??= webcrypto;
import {buildEvent,verifyChain,projectLedger,exportJSONL,importJSONL,redact,canonicalize} from "../src/ledger.js";

const worker={worker_id:"legion.root",address:["macro:legion"],parent_worker_id:null,level:"macro",capabilities_digest:"a".repeat(64),incarnation:1};
const child={worker_id:"legion.root.nano.01",address:["macro:legion","cell:research","micro:planner","nano:01"],parent_worker_id:"legion.root",level:"nano",capabilities_digest:"b".repeat(64),incarnation:1};
const base={ledger_id:"test-ledger",worker,correlation_id:"corr-1"};
test("canonicalization sorts object keys and rejects NaN",()=>{assert.equal(canonicalize({z:1,a:2}),'{"a":2,"z":1}');assert.throws(()=>canonicalize(NaN));});
test("build, verify, replay and export/import",async()=>{
 const a=await buildEvent({...base,type:"worker.spawn",payload:{child_worker_id:child.worker_id,requested_scope:["ledger:append"]}},{writerId:"writer-a"});
 const b=await buildEvent({...base,worker:child,type:"worker.handshake",payload:{protocol:"heavenzfire.event.v1",capabilities_digest:child.capabilities_digest}},{prevHash:a.hash,sequence:2,lamport:2,writerId:"writer-a"});
 const c=await buildEvent({...base,worker:child,type:"task.result",payload:{task_id:"T-1",result_ref:"evidence/W2-5/result.json"}},{prevHash:b.hash,sequence:3,lamport:3,writerId:"writer-a"});
 const events=[a,b,c], check=await verifyChain(events,{expectedLedgerId:"test-ledger"});
 assert.equal(check.valid,true);assert.equal(check.count,3);
 assert.equal(projectLedger(events).tasks["T-1"].status,"result");
 const imported=await importJSONL(exportJSONL(events),{expectedLedgerId:"test-ledger"});
 assert.equal(imported.verification.valid,true);
});
test("tampering and reordering are detected",async()=>{
 const a=await buildEvent({...base,type:"worker.spawn",payload:{child_worker_id:child.worker_id,requested_scope:["ledger:append"]}},{writerId:"writer-a"});
 const b=await buildEvent({...base,type:"task.assign",payload:{task_id:"T-2"}},{prevHash:a.hash,sequence:2,lamport:2,writerId:"writer-a"});
 const altered={...b,payload:{task_id:"T-evil"}};
 assert.equal((await verifyChain([a,altered])).reason,"hash");
 assert.equal((await verifyChain([b,a])).reason,"previous_hash");
});
test("secret-like keys are redacted recursively",()=>{const x=redact({safe:"ok",api_key:"abc",nested:{Authorization:"Bearer x"}});assert.equal(x.api_key,"[REDACTED]");assert.equal(x.nested.Authorization,"[REDACTED]");});
test("duplicate event ids are rejected",async()=>{
 const a=await buildEvent({...base,type:"worker.spawn",payload:{child_worker_id:child.worker_id,requested_scope:["ledger:append"]}},{writerId:"writer-a"});
 const b=await buildEvent({...base,event_id:a.event_id,type:"task.start",payload:{task_id:"T-duplicate"}},{prevHash:a.hash,sequence:2,lamport:2,writerId:"writer-a"});
 assert.equal((await verifyChain([a,b])).reason,"duplicate_event_id");
});
test("bad fractal lineage address is rejected",async()=>{
 await assert.rejects(()=>buildEvent({...base,worker:{...child,address:["nano:01","macro:legion"]},type:"worker.spawn",payload:{child_worker_id:child.worker_id,requested_scope:["ledger:append"]}},{writerId:"writer-a"}));
});

test("published deterministic lifecycle vectors verify against fixed SHA-256 chain",async()=>{
 const raw=await readFile(new URL("../test-vectors/lifecycle.jsonl",import.meta.url),"utf8");
 const events=raw.trim().split(/\r?\n/).map(line=>JSON.parse(line));
 const result=await verifyChain(events,{expectedLedgerId:"legion-demo-v1"});
 assert.equal(result.valid,true);
 assert.equal(result.head_hash,"7f8e90cf1dbdad7672959190ff2fc933218f45c30f57534d6244971b7dda1f1a");
});
