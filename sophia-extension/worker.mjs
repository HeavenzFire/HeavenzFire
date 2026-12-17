/* Ephemeral MV3 service worker. No persistent background page, telemetry or remote code. */
export const ALLOW=1, ABSTAIN=0, DENY=-1;
export function canonical(value){
 if(value===null||typeof value==="string"||typeof value==="boolean")return JSON.stringify(value);
 if(typeof value==="number"&&Number.isFinite(value))return JSON.stringify(value);
 if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
 if(typeof value==="object"&&Object.getPrototypeOf(value)===Object.prototype){
  const keys=Object.keys(value).sort();return "{"+keys.map(k=>JSON.stringify(k)+":"+canonical(value[k])).join(",")+"}";
 }
 throw new TypeError("non_canonical_message_value");
}
export async function sha256(value,cryptoApi=globalThis.crypto){
 const bytes=new TextEncoder().encode(canonical(value)),digest=await cryptoApi.subtle.digest("SHA-256",bytes);
 return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
export class MemoryReplayStore{
 constructor(state={sequence:0,nonces:new Set()}){this.state=state;}
 async consume(nonce,sequence){
  if(this.state.nonces.has(nonce))return DENY;
  this.state.nonces.add(nonce);
  if(!Number.isSafeInteger(sequence)||sequence<1||sequence<=this.state.sequence)return DENY;
  if(sequence!==this.state.sequence+1)return ABSTAIN;
  this.state.sequence=sequence;return ALLOW;
 }
}
export function createIndexedDbReplayStore(indexedDBApi=globalThis.indexedDB){
 return {consume(nonce,sequence){return new Promise(resolve=>{
  let outcome=ABSTAIN;
  const open=indexedDBApi.open("sophia-gate-v1",1);
  open.onupgradeneeded=()=>{
   open.result.createObjectStore("state",{keyPath:"key"});
   open.result.createObjectStore("nonces",{keyPath:"nonce"});
   open.transaction.objectStore("state").put({key:"sequence",value:0});
  };
  open.onerror=()=>resolve(ABSTAIN);
  open.onsuccess=()=>{
   const db=open.result,tx=db.transaction(["state","nonces"],"readwrite");
   const state=tx.objectStore("state"),nonces=tx.objectStore("nonces"),prior=nonces.get(nonce);
   prior.onsuccess=()=>{
    if(prior.result){outcome=DENY;tx.abort();return;}
    nonces.add({nonce});
    const current=state.get("sequence");
    current.onsuccess=()=>{
     const last=current.result?.value;
     if(!Number.isSafeInteger(last)){outcome=ABSTAIN;return;}
     if(!Number.isSafeInteger(sequence)||sequence<1){outcome=ABSTAIN;return;}
     if(sequence<=last){outcome=DENY;return;}
     if(sequence!==last+1){outcome=ABSTAIN;return;}
     state.put({key:"sequence",value:sequence});outcome=ALLOW;
    };
   };
   tx.oncomplete=()=>{db.close();resolve(outcome);};
   tx.onabort=()=>{db.close();resolve(outcome===DENY?DENY:ABSTAIN);};
   tx.onerror=()=>{db.close();resolve(ABSTAIN);};
  };
 });}};
}
function validSender(sender,extensionId){
 if(!sender||sender.id!==extensionId||sender.frameId!==0)return false;
 const extensionPage=typeof sender.url==="string"&&sender.url.startsWith("chrome-extension://"+extensionId+"/");
 const contentScript=sender.tab&&Number.isSafeInteger(sender.tab.id);
 return Boolean(extensionPage||contentScript);
}
export async function evaluateMessage(message,sender,store,verifyAttestation=async()=>false,
 now=Date.now()/1000,extensionId="sophia-test-extension"){
 try{
  if(!validSender(sender,extensionId))return {decision:ABSTAIN,reason:"unverified_sender"};
  if(!message||typeof message!=="object"||Array.isArray(message))return {decision:ABSTAIN,reason:"malformed_message"};
  if(typeof message.nonce!=="string"||!message.nonce)return {decision:ABSTAIN,reason:"missing_replay_nonce"};
  const replay=await store.consume(message.nonce,message.sequence);
  if(Number.isSafeInteger(message.sequence)&&replay!==ALLOW)
   return {decision:replay,reason:replay===DENY?"replay_or_sequence_violation":"sequence_gap_or_store_unavailable"};
  if(!Number.isSafeInteger(message.sequence)||message.sequence<1)return {decision:ABSTAIN,reason:"malformed_sequence"};
  const required=["type","schema_version","subject","action","payload","payload_sha256","evidence_sha256","nonce","sequence",
   "issued_at","expires_at","attestation_ref","provenance","signature","algorithm","decision","reason","policy_version","cell_id","scale","conflict","verified_violation"];
  if(Object.keys(message).sort().join("|")!==required.slice().sort().join("|")||
     message.type!=="HF_GATE_EVALUATE"||message.schema_version!=="1.0")
   return {decision:ABSTAIN,reason:"schema_or_version_mismatch"};
  if(message.verified_violation===true)return {decision:DENY,reason:"verified_violation"};
  if(message.verified_violation!==false||message.conflict!==false)
   return {decision:ABSTAIN,reason:"conflicting_or_malformed_evidence"};
  if(typeof message.subject!=="string"||!message.subject||typeof message.action!=="string"||!message.action||
     typeof message.attestation_ref!=="string"||!message.attestation_ref||
     typeof message.signature!=="string"||!message.signature||typeof message.provenance!=="string"||!message.provenance||
     typeof message.policy_version!=="string"||!message.policy_version||typeof message.cell_id!=="string"||!message.cell_id||
     typeof message.reason!=="string"||!message.reason||message.algorithm!=="HMAC-SHA256-fixture"||
     !Number.isSafeInteger(message.scale)||message.scale<0||!Number.isFinite(message.issued_at)||!Number.isFinite(message.expires_at)||
     !Number.isSafeInteger(message.decision)||![-1,0,1].includes(message.decision))
   return {decision:ABSTAIN,reason:"malformed_provenance"};
  if(!Number.isFinite(now)||message.issued_at>now||message.expires_at<=now||
     message.expires_at<message.issued_at||now-message.issued_at>60)
   return {decision:ABSTAIN,reason:"stale_or_future_message"};
  const payloadHash=await sha256(message.payload);
  if(payloadHash!==message.payload_sha256||payloadHash!==message.evidence_sha256)return {decision:DENY,reason:"payload_hash_mismatch"};
  const verified=await verifyAttestation(message);
  if(verified!==true)return {decision:ABSTAIN,reason:"production_trust_root_unavailable_or_unverified"};
  if(message.decision===DENY)return {decision:DENY,reason:"verified_signed_denial"};
  if(message.decision===ABSTAIN)return {decision:ABSTAIN,reason:"verified_signed_abstention"};
  return {decision:ALLOW,reason:"verified_signed_positive_proof",evidence_sha256:payloadHash,cell_id:message.cell_id,scale:message.scale,policy_version:message.policy_version};
 }catch{return {decision:ABSTAIN,reason:"internal_error_fail_closed"};}
}
export async function activateTab(tab,proofProvider,store,verifyAttestation,scriptingApi,extensionId){
 try{
  if(!Number.isSafeInteger(tab?.id))return {decision:ABSTAIN,reason:"invalid_tab"};
  const proof=await proofProvider(tab);
  const sender={id:extensionId,frameId:0,tab,url:"chrome-extension://"+extensionId+"/worker.mjs"};
  const decision=await evaluateMessage(proof,sender,store,verifyAttestation);
  if(decision.decision!==ALLOW)return decision;
  await scriptingApi.executeScript({target:{tabId:tab.id},files:["content.js"]});
  return decision;
 }catch{return {decision:ABSTAIN,reason:"tab_activation_error_fail_closed"};}
}
if(typeof chrome!=="undefined"&&chrome.runtime?.onMessage){
 const replayStore=createIndexedDbReplayStore();
 chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  if(message?.type==="HF_GATE_EVALUATE"){
   evaluateMessage(message,sender,replayStore).then(sendResponse,()=>sendResponse({decision:ABSTAIN,reason:"worker_error_fail_closed"}));
   return true;
  }
  if(message?.type==="SOPHIA_HELLO"){sendResponse({decision:ABSTAIN,reason:"client_connected_no_authority"});return false;}
  return false;
 });
 // The coordinator proof provider is deliberately absent; tab injection abstains.
 chrome.action.onClicked.addListener(async tab=>{
  await activateTab(tab,async()=>null,replayStore,undefined,chrome.scripting,chrome.runtime.id);
 });
}
