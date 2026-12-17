import test from "node:test";
import assert from "node:assert/strict";
import {MessageChannel} from "node:worker_threads";
import {requestCoordinatorDecision,ALLOW,ABSTAIN,DENY} from "../coordinator-transport.mjs";
test("local MessagePort accepts only verified ternary response",async()=>{
 const {port1,port2}=new MessageChannel();port2.on("message",m=>port2.postMessage({request_id:m.request_id,decision:1,evidence_sha256:"a".repeat(64)}));
 const result=await requestCoordinatorDecision(port1,{request_id:"r1",nonce:"n1",sequence:1},async r=>r.evidence_sha256==="a".repeat(64));
 assert.equal(result.decision,ALLOW);port1.close();port2.close();
});
test("local transport abstains on signature verification failure",async()=>{
 const {port1,port2}=new MessageChannel();port2.on("message",m=>port2.postMessage({request_id:m.request_id,decision:1}));
 const result=await requestCoordinatorDecision(port1,{request_id:"r2",nonce:"n2",sequence:1},async()=>false);
 assert.equal(result.decision,ABSTAIN);port1.close();port2.close();
});
test("local transport preserves verified DENY and ABSTAIN",async()=>{
 for(const decision of [DENY,ABSTAIN]){
  const {port1,port2}=new MessageChannel();port2.on("message",m=>port2.postMessage({request_id:m.request_id,decision}));
  const result=await requestCoordinatorDecision(port1,{request_id:"r3",nonce:"n3",sequence:1},async()=>true);
  assert.equal(result.decision,decision);port1.close();port2.close();
 }
});
test("local transport timeout abstains",async()=>{
 const {port1,port2}=new MessageChannel();const result=await requestCoordinatorDecision(port1,{request_id:"r4",nonce:"n4",sequence:1},async()=>true,5);
 assert.equal(result.decision,ABSTAIN);port1.close();port2.close();
});
