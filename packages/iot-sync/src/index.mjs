/**
 * heavenzfire.event.v1 — offline-first, device-scoped event replication.
 * No network activity occurs unless an explicit allowlisted transport is supplied.
 */
import { createHash, webcrypto } from "node:crypto";

export const EVENT_SCHEMA = "heavenzfire.event.v1";
const digest = async (value) => createHash("sha256").update(stableStringify(value)).digest("hex");
export function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}
const validId = v => typeof v === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(v);
const compareClock = (a,b) => a.counter !== b.counter ? a.counter-b.counter : a.deviceId.localeCompare(b.deviceId);

export function createEvent({ deviceId, counter, key, value, eventId = `${deviceId}:${counter}`, timestamp = new Date().toISOString() }) {
  if (!validId(deviceId) || !validId(eventId) || !validId(key)) throw new TypeError("invalid deviceId, eventId, or key");
  if (!Number.isSafeInteger(counter) || counter < 1) throw new TypeError("counter must be a positive safe integer");
  if (!Number.isFinite(Date.parse(timestamp))) throw new TypeError("timestamp must be an ISO-compatible date");
  return Object.freeze({
    schema: EVENT_SCHEMA, eventId, deviceId, counter, timestamp,
    kind: "register.set", key, value,
    clock: { counter, deviceId }
  });
}
export function validateEvent(event) {
  if (!event || event.schema !== EVENT_SCHEMA || event.kind !== "register.set" ||
      !validId(event.eventId) || !validId(event.deviceId) || !validId(event.key) ||
      !Number.isSafeInteger(event.counter) || event.counter < 1 ||
      event.clock?.counter !== event.counter || event.clock?.deviceId !== event.deviceId ||
      !Number.isFinite(Date.parse(event.timestamp))) throw new TypeError("invalid heavenzfire.event.v1 event");
  return event;
}

/** LWW-register CRDT. Ties are resolved by stable deviceId ordering. */
export function mergeEvents(...collections) {
  const byId = new Map();
  for (const event of collections.flat()) {
    validateEvent(event);
    const prior = byId.get(event.eventId);
    if (prior && stableStringify(prior) !== stableStringify(event)) throw new Error(`event ID collision: ${event.eventId}`);
    byId.set(event.eventId, event);
  }
  const events = [...byId.values()].sort((a,b) => a.counter-b.counter || a.deviceId.localeCompare(b.deviceId) || a.eventId.localeCompare(b.eventId));
  const state = {};
  for (const event of events) {
    const prior = state[event.key];
    if (!prior || compareClock(event.clock, prior.clock) > 0) state[event.key] = { value:event.value, clock:event.clock, eventId:event.eventId };
  }
  return { events, state };
}

export class MemoryStore {
  constructor() { this.events = new Map(); this.acked = new Set(); this.head = "GENESIS"; }
  async append(event) {
    validateEvent(event);
    const old=this.events.get(event.eventId);
    if (old && stableStringify(old)!==stableStringify(event)) throw new Error("event ID collision");
    this.events.set(event.eventId,event);
    return !old;
  }
  async pending(limit=100) { return [...this.events.values()].filter(e=>!this.acked.has(e.eventId)).slice(0,limit); }
  async acknowledge(ids) { for (const id of ids) if(this.events.has(id)) this.acked.add(id); }
  async all() { return [...this.events.values()]; }
}

/** Hash-linked append-only ledger. Detects edits/reordering; not a signed identity proof. */
export class HashLedger {
  constructor(store = new MemoryStore()) { this.store=store; this.records=[]; }
  async append(event) {
    validateEvent(event);
    if (this.records.some(r=>r.eventId===event.eventId)) return this.records.find(r=>r.eventId===event.eventId);
    const previousHash=this.records.at(-1)?.hash ?? "GENESIS";
    const body={ sequence:this.records.length+1, previousHash, event };
    const record={...body, hash:await digest(body)};
    this.records.push(record);
    await this.store.append(event);
    return record;
  }
  async verify() {
    let previousHash="GENESIS";
    for(let i=0;i<this.records.length;i++){
      const {hash,...body}=this.records[i];
      if(body.sequence!==i+1 || body.previousHash!==previousHash || await digest(body)!==hash) return {valid:false,index:i};
      previousHash=hash;
    }
    return {valid:true,records:this.records.length,head:previousHash};
  }
}

/** Explicit allowlist is mandatory. This transport never follows redirects. */
export function createAllowlistedTransport({ allowedOrigins = [], fetchImpl = globalThis.fetch } = {}) {
  const allow=new Set(allowedOrigins.map(v=>new URL(v).origin));
  return async (endpoint, events) => {
    const url=new URL(endpoint);
    if(url.protocol!=="https:" && url.hostname!=="localhost" && url.hostname!=="127.0.0.1") throw new Error("transport requires HTTPS or loopback");
    if(!allow.has(url.origin)) throw new Error("egress denied: origin is not allowlisted");
    if(typeof fetchImpl!=="function") throw new Error("fetch unavailable");
    const response=await fetchImpl(url,{method:"POST",redirect:"error",headers:{"content-type":"application/json","x-heavenzfire-schema":EVENT_SCHEMA},body:JSON.stringify({schema:EVENT_SCHEMA,events})});
    if(!response.ok) throw new Error(`sync failed: HTTP ${response.status}`);
    return response.json();
  };
}

export class StoreForwardSync {
  constructor({store=new MemoryStore(), transport=null, endpoint=null, deviceId}) {
    if(!validId(deviceId)) throw new TypeError("deviceId required");
    this.store=store; this.transport=transport; this.endpoint=endpoint; this.deviceId=deviceId; this.running=false;
  }
  async enqueue(event) { if(event.deviceId!==this.deviceId) throw new Error("cannot enqueue another device's event"); return this.store.append(event); }
  async syncOnce({limit=100}={}) {
    if(this.running) return {status:"busy",sent:0};
    if(!this.transport || !this.endpoint) return {status:"offline",sent:0};
    this.running=true;
    try {
      const batch=await this.store.pending(limit);
      if(!batch.length) return {status:"idle",sent:0};
      const result=await this.transport(this.endpoint,batch);
      const accepted=Array.isArray(result?.acceptedEventIds) ? result.acceptedEventIds : [];
      await this.store.acknowledge(accepted);
      return {status:"synced",sent:accepted.length,remaining:(await this.store.pending()).length};
    } finally { this.running=false; }
  }
}

export function createIndexedDBStore({ indexedDBImpl=globalThis.indexedDB, name="heavenzfire-iot-sync-v1" }={}) {
  if(!indexedDBImpl) throw new Error("IndexedDB unavailable");
  let dbPromise;
  const db=()=>dbPromise ??=new Promise((resolve,reject)=>{
    const req=indexedDBImpl.open(name,1);
    req.onupgradeneeded=()=>{const d=req.result;if(!d.objectStoreNames.contains("events"))d.createObjectStore("events",{keyPath:"eventId"});if(!d.objectStoreNames.contains("acked"))d.createObjectStore("acked",{keyPath:"eventId"});};
    req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);
  });
  const tx=async (store,mode,fn)=>{const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction(store,mode),s=t.objectStore(store);let result;try{result=fn(s)}catch(e){reject(e);return;}t.oncomplete=()=>resolve(result?.result);t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);});};
  return {
    async append(e){validateEvent(e);const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction("events","readwrite"),s=t.objectStore("events"),g=s.get(e.eventId);g.onsuccess=()=>{if(g.result&&stableStringify(g.result)!==stableStringify(e)){t.abort();reject(new Error("event ID collision"));return;}if(!g.result)s.put(e);};t.oncomplete=()=>resolve(!g.result);t.onerror=()=>reject(t.error);});},
    async all(){return tx("events","readonly",s=>s.getAll());},
    async pending(limit=100){const [events,acked]=await Promise.all([tx("events","readonly",s=>s.getAll()),tx("acked","readonly",s=>s.getAll())]);const ids=new Set(acked.map(x=>x.eventId));return events.filter(e=>!ids.has(e.eventId)).slice(0,limit);},
    async acknowledge(ids){const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction("acked","readwrite"),s=t.objectStore("acked");ids.forEach(eventId=>s.put({eventId}));t.oncomplete=resolve;t.onerror=()=>reject(t.error);});}
  };
}

export async function registerPermanentServiceWorker({navigatorImpl=globalThis.navigator, scriptURL="/heavenzfire-iot-sw.js", scope="/"}={}) {
  if(!navigatorImpl?.serviceWorker) throw new Error("service workers unavailable");
  return navigatorImpl.serviceWorker.register(scriptURL,{scope,updateViaCache:"none"});
}
