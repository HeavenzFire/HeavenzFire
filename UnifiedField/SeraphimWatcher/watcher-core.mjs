import { createHash } from "node:crypto";
export const SCHEMA = "heavenzfire.seraphim.event.v1";
export const MAX_ORIGINS = 32, MAX_LOGICAL_WATCHERS = 4096, MAX_LEDGER_EVENTS = 5000;
const ZERO_HASH = "0".repeat(64);
const METHODS = new Set(["GET","HEAD","POST","PUT","PATCH","DELETE","OPTIONS","OTHER"]);
const TYPES = new Set(["document","script","style","image","font","media","fetch","xhr","other"]);
const KINDS = new Set(["navigation","request","response","policy","worker"]);
function bounded(v, field, max=128) { if(typeof v!=="string"||!v.trim()||v.length>max) throw new TypeError(field+" must be a non-empty string no longer than "+max+" characters"); return v.trim(); }
export function normalizeOrigin(value) {
  if(typeof value!=="string"||value.length>512) throw new TypeError("origin must be a URL string");
  const u=new URL(value);
  if(u.username||u.password||u.pathname!=="/"||u.search||u.hash) throw new TypeError("origin must not contain credentials, a path, query, or fragment");
  if(u.protocol!=="https:"&&!(u.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(u.hostname))) throw new TypeError("only HTTPS origins and loopback HTTP origins are permitted");
  return u.origin;
}
export function validateConsent(c,now=Date.now()) {
  if(!c||typeof c!=="object"||Array.isArray(c)) throw new TypeError("consent is required");
  if(c.schema!=="heavenzfire.seraphim.consent.v1") throw new TypeError("unsupported consent schema");
  if(c.enabled!==true) throw new Error("monitoring is not enabled by consent");
  if(!Array.isArray(c.origins)||c.origins.length<1||c.origins.length>MAX_ORIGINS) throw new RangeError("consent must name between 1 and "+MAX_ORIGINS+" exact origins");
  const origins=[...new Set(c.origins.map(normalizeOrigin))];
  if(origins.length!==c.origins.length) throw new TypeError("consent origins must be unique");
  const start=Date.parse(bounded(c.grantedAt,"grantedAt",64)), end=Date.parse(bounded(c.expiresAt,"expiresAt",64));
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end<=now) throw new Error("consent timestamps are invalid or expired");
  if(!Array.isArray(c.capabilities)||c.capabilities.some(x=>!["navigation","request-metadata","policy","worker-health"].includes(x))) throw new TypeError("consent contains an unsupported capability");
  return Object.freeze({origins,expiresAt:end,capabilities:[...new Set(c.capabilities)]});
}
export function createWatcherHierarchy(consent,options={}) {
  const grant=validateConsent(consent,options.now??Date.now()), per=options.watchersPerOrigin??256;
  if(!Number.isSafeInteger(per)||per<1||per>1024) throw new RangeError("watchersPerOrigin must be between 1 and 1024");
  const count=2+grant.origins.length*(2+per);
  if(count>MAX_LOGICAL_WATCHERS) throw new RangeError("logical watcher limit exceeded");
  const nodes=[{id:"seraphim:root",level:"root",parentId:null},{id:"seraphim:device",level:"device",parentId:"seraphim:root"}];
  for(const origin of grant.origins) {
    const key=createHash("sha256").update(origin).digest("hex").slice(0,16), browser="seraphim:browser:"+key, oid="seraphim:origin:"+key;
    nodes.push({id:browser,level:"browser",parentId:"seraphim:device"},{id:oid,level:"origin",parentId:browser});
    for(let i=0;i<per;i++) nodes.push({id:oid+":watcher:"+String(i).padStart(4,"0"),level:"watcher",parentId:oid});
  }
  return Object.freeze({schema:"heavenzfire.seraphim.hierarchy.v1",mode:"logical-sharded",processCount:1,watcherCount:nodes.length,origins:grant.origins,nodes});
}
function canonicalEvent(input,origins,now) {
  if(!input||typeof input!=="object"||Array.isArray(input)) throw new TypeError("event must be an object");
  const origin=normalizeOrigin(input.origin);
  if(!origins.includes(origin)) throw new Error("event origin is outside the consent allowlist");
  const kind=bounded(input.kind,"kind",32); if(!KINDS.has(kind)) throw new TypeError("unsupported event kind");
  const method=input.method==null?null:bounded(input.method.toUpperCase(),"method",16); if(method!==null&&!METHODS.has(method)) throw new TypeError("unsupported method");
  const resourceType=input.resourceType==null?"other":bounded(input.resourceType,"resourceType",24); if(!TYPES.has(resourceType)) throw new TypeError("unsupported resource type");
  const status=input.status==null?null:input.status; if(status!==null&&(!Number.isInteger(status)||status<100||status>599)) throw new TypeError("status must be an HTTP status code");
  return {schema:SCHEMA,origin,kind,method,resourceType,status,observedAt:input.observedAt==null?new Date(now).toISOString():bounded(input.observedAt,"observedAt",64)};
}
function hashEntry(e) { return createHash("sha256").update(JSON.stringify({sequence:e.sequence,previousHash:e.previousHash,event:e.event})).digest("hex"); }
export class SeraphimWatcher {
  #grant; #events=[]; #headHash=ZERO_HASH; #sequence=0; #enabled=true;
  constructor(consent,options={}) { this.#grant=validateConsent(consent,options.now??Date.now()); this.hierarchy=createWatcherHierarchy(consent,options); }
  get status() { return Object.freeze({enabled:this.#enabled,watcherCount:this.hierarchy.watcherCount,processCount:1,originCount:this.#grant.origins.length,eventCount:this.#events.length,alertCount:this.#events.filter(e=>e.event.kind==="alert").length,headHash:this.#headHash}); }
  observe(input,now=Date.now()) {
    if(!this.#enabled) throw new Error("watcher is disabled");
    if(now>=this.#grant.expiresAt) { this.revoke(); throw new Error("consent expired; watcher revoked"); }
    if(this.#events.length>=MAX_LEDGER_EVENTS) throw new RangeError("local event ledger is full; export or clear it before continuing");
    const event=canonicalEvent(input,this.#grant.origins,now);
    const entry=this.#append(event);
    if(event.status!==null) {
      const rule=event.status>=500?{ruleId:"upstream-server-error",severity:"high"}:
        ([401,403,429].includes(event.status)?{ruleId:"access-or-rate-limit",severity:"medium"}:null);
      if(rule) this.#append({schema:SCHEMA,origin:event.origin,kind:"alert",method:null,resourceType:"other",status:event.status,observedAt:event.observedAt,...rule,triggeringSequence:entry.sequence});
    }
    return entry;
  }
  #append(event) {
    const entry={sequence:++this.#sequence,previousHash:this.#headHash,event};
    entry.entryHash=hashEntry(entry); this.#headHash=entry.entryHash; this.#events.push(Object.freeze(entry)); return entry;
  }
  exportLedger() { return Object.freeze({schema:"heavenzfire.seraphim.ledger.v1",count:this.#events.length,headHash:this.#headHash,entries:this.#events.map(e=>({...e,event:{...e.event}}))}); }
  revoke() { this.#enabled=false; this.#grant=Object.freeze({origins:[],expiresAt:0,capabilities:[]}); return this.status; }
  clearLocalLedger() { this.#events=[]; this.#sequence=0; this.#headHash=ZERO_HASH; return this.status; }
}
export function verifyLedger(ledger) {
  if(!ledger||ledger.schema!=="heavenzfire.seraphim.ledger.v1"||!Array.isArray(ledger.entries)) throw new TypeError("invalid SERAPHIM ledger");
  let prev=ZERO_HASH;
  for(let i=0;i<ledger.entries.length;i++) { const e=ledger.entries[i]; if(e.sequence!==i+1||e.previousHash!==prev) throw new Error("ledger chain discontinuity at entry "+(i+1)); const expected=hashEntry(e); if(e.entryHash!==expected) throw new Error("ledger hash mismatch at entry "+(i+1)); prev=e.entryHash; }
  if(ledger.count!==ledger.entries.length||ledger.headHash!==prev) throw new Error("ledger summary does not match entries");
  return {ok:true,count:ledger.entries.length,headHash:prev};
}
