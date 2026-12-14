/* Deploy only on an origin you own/control after explicit user consent.
 * Metadata-only, same-origin IndexedDB storage. No outbound transport.
 */
const DB_NAME="heavenzfire-seraphim-local", STORE="events", CONSENT_KEY="consent", MAX_EVENTS=5000;
function openDb(){return new Promise((resolve,reject)=>{const r=indexedDB.open(DB_NAME,1);r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains(STORE)){const s=db.createObjectStore(STORE,{keyPath:"id",autoIncrement:true});s.createIndex("observedAt","observedAt");}};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function readConsent(){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readonly"),r=tx.objectStore(STORE).get(CONSENT_KEY);r.onsuccess=()=>{db.close();resolve(r.result?.value||null);};r.onerror=()=>{db.close();reject(r.error);};});}
async function writeConsent(value){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).put({id:CONSENT_KEY,value});tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>{db.close();reject(tx.error);};});}
async function recordMetadata(request){
  const c=await readConsent();const expiry=Date.parse(c?.expiresAt);if(!c||c.enabled!==true||!Number.isFinite(expiry)||expiry<=Date.now())return;
  const origin=self.location.origin;if(!Array.isArray(c.origins)||!c.origins.includes(origin))return;
  const entry={schema:"heavenzfire.seraphim.browser-event.v1",origin,kind:request.mode==="navigate"?"navigation":"request",method:["GET","HEAD","POST","PUT","PATCH","DELETE","OPTIONS"].includes(request.method)?request.method:"OTHER",resourceType:["document","script","style","image","font","media"].includes(request.destination)?request.destination:"other",observedAt:new Date().toISOString()};
  const db=await openDb();await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite"),s=tx.objectStore(STORE),count=s.count();count.onsuccess=()=>{if(count.result<MAX_EVENTS)s.add(entry);};tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});db.close();
}
self.addEventListener("install",e=>e.waitUntil(self.skipWaiting()));
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));
self.addEventListener("fetch",e=>{e.waitUntil(recordMetadata(e.request).catch(()=>{}));});
self.addEventListener("message",e=>{
  const source=e.source?.url?new URL(e.source.url).origin:null;if(source!==self.location.origin)return;
  const m=e.data;if(!m||typeof m!=="object")return;
  if(m.type==="SERAPHIM_ENABLE"&&m.confirmed===true){
    const c=m.consent;if(!c||c.enabled!==true||!Array.isArray(c.origins)||c.origins.length!==1||c.origins[0]!==self.location.origin||!Number.isFinite(Date.parse(c.expiresAt))||Date.parse(c.expiresAt)<=Date.now())return;
    e.waitUntil(writeConsent({enabled:true,origins:[self.location.origin],expiresAt:c.expiresAt}));
  }else if(m.type==="SERAPHIM_REVOKE"){
    e.waitUntil(writeConsent({enabled:false,origins:[],expiresAt:new Date(0).toISOString()}));
  }else if(m.type==="SERAPHIM_STATUS"){
    e.waitUntil(readConsent().then(c=>e.source?.postMessage({type:"SERAPHIM_STATUS",enabled:c?.enabled===true&&Number.isFinite(Date.parse(c.expiresAt))&&Date.parse(c.expiresAt)>Date.now(),origin:self.location.origin})));
  }
});
