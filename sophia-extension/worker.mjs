/* Ephemeral MV3 service worker. No persistent background page, telemetry or remote code. */
export const ALLOW=1, ABSTAIN=0, DENY=-1;
export function canonical(value) {
 if(value===null||typeof value==="string"||typeof value==="boolean") return JSON.stringify(value);
 if(typeof value==="number"&&Number.isFinite(value)) return JSON.stringify(value);
 if(Array.isArray(value)) return "["+value.map(canonical).join(",")+"]";
 if(typeof value==="object"&&Object.getPrototypeOf(value)===Object.prototype){
  const keys=Object.keys(value).sort(); return "{"+keys.map(k=>JSON.stringify(k)+":"+canonical(value[k])).join(",")+"}";
 }
 throw new TypeError("non_canonical_message_value");
}
export async function sha256(value,cryptoApi=globalThis.crypto){
 const bytes=new TextEncoder().encode(canonical(value));
 const digest=await cryptoApi.subtle.digest("SHA-256",bytes);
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
   const db=open.result;db.createObjectStore("state",{keyPath:"key"});db.createObjectStore("nonces",{keyPath:"nonce"});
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
