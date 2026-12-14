/**
 * HeavenzFire Event Ledger v1 — dependency-free ESM.
 * Hashes are integrity links, not identity/authenticity signatures.
 */
const SCHEMA_ID = "heavenzfire.event.v1";
const GENESIS = "GENESIS";
const LEVELS = ["macro", "cell", "micro", "nano", "quantum"];
const TYPES = ["worker.spawn","worker.handshake","task.assign","task.start","task.result","task.fail","worker.verify","merge.gate"];

export function canonicalize(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Non-finite numbers are not canonical JSON");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return "[" + value.map(canonicalize).join(",") + "]";
  if (typeof value === "object") {
    const keys = Object.keys(value).sort();
    return "{" + keys.map(k => JSON.stringify(k)+":"+canonicalize(value[k])).join(",") + "}";
  }
  throw new TypeError("Unsupported canonical JSON value");
}

const bytesToHex = bytes => [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,"0")).join("");
const hexToBytes = hex => new Uint8Array(hex.match(/.{2}/g).map(x=>parseInt(x,16)));
async function sha256(text) {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) throw new Error("WebCrypto SHA-256 unavailable");
  return bytesToHex(await cryptoApi.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}
export const digest = async value => sha256(canonicalize(value));

export function validateWorker(worker) {
  if (!worker || typeof worker.worker_id !== "string" || worker.worker_id.length < 3) throw new TypeError("worker.worker_id required");
  if (!Array.isArray(worker.address) || !worker.address.length || worker.address.length > 16) throw new TypeError("worker.address required");
  if (!LEVELS.includes(worker.level)) throw new TypeError("invalid worker.level");
  if (worker.address[0]?.split(":")[0] !== "macro") throw new TypeError("fractal address must begin at macro root");
  if (worker.address.some((part,i)=>!new RegExp("^(macro|cell|micro|nano|quantum):[a-zA-Z0-9._-]{1,64}$").test(part) || (i && LEVELS.indexOf(part.split(":")[0]) <= LEVELS.indexOf(worker.address[i-1].split(":")[0])))) throw new TypeError("invalid or non-descending fractal address");
  if (worker.address.at(-1).split(":")[0] !== worker.level) throw new TypeError("worker.level must match final fractal address segment");
  if (worker.parent_worker_id === undefined) throw new TypeError("parent_worker_id must be explicit (null for root)");
  if (worker.address.length === 1 && worker.parent_worker_id !== null) throw new TypeError("macro root parent_worker_id must be null");
  if (worker.address.length > 1 && (typeof worker.parent_worker_id !== "string" || !worker.parent_worker_id)) throw new TypeError("non-root worker requires parent_worker_id");
  if (!/^[a-f0-9]{64}$/.test(worker.capabilities_digest)) throw new TypeError("capabilities_digest must be SHA-256");
  if (!Number.isSafeInteger(worker.incarnation) || worker.incarnation < 1) throw new TypeError("incarnation must be positive integer");
  return true;
}

export function redact(value, {keys = [/secret/i,/token/i,/password/i,/authorization/i,/cookie/i,/api[_-]?key/i,/private[_-]?key/i], replacement = "[REDACTED]"} = {}) {
  if (Array.isArray(value)) return value.map(v=>redact(v,{keys,replacement}));
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [key,val] of Object.entries(value)) out[key] = keys.some(rx=>rx.test(key)) ? replacement : redact(val,{keys,replacement});
  return out;
}

export async function buildEvent(input, {prevHash=GENESIS, sequence=1, lamport=1, writerId} = {}) {
  if (!TYPES.includes(input.type)) throw new TypeError("unsupported event type");
  validateWorker(input.worker);
  if (!writerId) throw new TypeError("writerId required");
  const body = {
    schema: SCHEMA_ID, event_id: input.event_id ?? crypto.randomUUID(),
    ledger_id: input.ledger_id, worker: input.worker, type: input.type,
    occurred_at: input.occurred_at ?? new Date().toISOString(),
    clock: {lamport, sequence, writer_id: writerId},
    correlation_id: input.correlation_id ?? input.event_id ?? crypto.randomUUID(),
    causation_id: input.causation_id ?? null,
    payload: redact(input.payload ?? {}), prev_hash: prevHash
  };
  if (!body.ledger_id || typeof body.ledger_id !== "string") throw new TypeError("ledger_id required");
  const requiredByType = {"worker.spawn":["child_worker_id","requested_scope"],"worker.handshake":["protocol","capabilities_digest"],"task.assign":["task_id"],"task.start":["task_id"],"task.result":["task_id","result_ref"],"task.fail":["task_id","failure_code"],"worker.verify":["subject_event_id","verdict"],"merge.gate":["target_ref","decision","policy_id","approver"]};
  for (const key of requiredByType[input.type]) if (!(key in body.payload)) throw new TypeError(input.type+" payload requires "+key);
  if (input.type === "merge.gate" && !["deny","abstain","allow"].includes(body.payload.decision)) throw new TypeError("merge.gate decision must be deny, abstain or allow");
  body.hash = await digest(body);
  return body;
}

export async function verifyChain(events, {expectedLedgerId} = {}) {
  let previous = GENESIS, sequence = 0, lamport = 0;
  const seen = new Set();
  for (const event of events) {
    if (event.schema !== SCHEMA_ID) return {valid:false,index:sequence,reason:"schema"};
    if (!TYPES.includes(event.type) || typeof event.ledger_id !== "string" || !event.ledger_id) return {valid:false,index:sequence,reason:"envelope"};
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(event.event_id ?? "")) return {valid:false,index:sequence,reason:"event_id"};
    if (!Number.isSafeInteger(event.clock?.sequence) || !Number.isSafeInteger(event.clock?.lamport) || typeof event.clock?.writer_id !== "string" || !event.clock.writer_id) return {valid:false,index:sequence,reason:"clock"};
    if (!event.payload || typeof event.payload !== "object" || Array.isArray(event.payload)) return {valid:false,index:sequence,reason:"payload"};
    if (!/^\\d{4}-\\d{2}-\\d{2}T/.test(event.occurred_at ?? "") || !Number.isFinite(Date.parse(event.occurred_at))) return {valid:false,index:sequence,reason:"occurred_at"};
    if (!/^[a-f0-9]{64}$/.test(event.hash ?? "")) return {valid:false,index:sequence,reason:"hash_format"};
    if (expectedLedgerId && event.ledger_id !== expectedLedgerId) return {valid:false,index:sequence,reason:"ledger_id"};
    if (seen.has(event.event_id)) return {valid:false,index:sequence,reason:"duplicate_event_id"};
    if (event.prev_hash !== previous) return {valid:false,index:sequence,reason:"previous_hash"};
    if (event.clock.sequence !== sequence + 1) return {valid:false,index:sequence,reason:"sequence"};
    if (event.clock.lamport <= lamport) return {valid:false,index:sequence,reason:"lamport"};
    const {hash,...body} = event;
    if (await digest(body) !== hash) return {valid:false,index:sequence,reason:"hash"};
    try { validateWorker(event.worker); } catch { return {valid:false,index:sequence,reason:"worker"}; }
    seen.add(event.event_id); previous = hash; sequence++; lamport = event.clock.lamport;
  }
  return {valid:true,count:sequence,head_hash:previous,last_lamport:lamport};
}

export function projectLedger(events) {
  const state = {workers:{},tasks:{},verifications:[],merge_gates:[],last_sequence:0};
  for (const e of events) {
    state.last_sequence = e.clock.sequence;
    const id = e.worker.worker_id;
    if (e.type === "worker.spawn") state.workers[id] = {worker:e.worker,status:"spawned",spawn_event:e.event_id};
    if (e.type === "worker.handshake") state.workers[id] = {...state.workers[id],status:"handshaken",handshake_event:e.event_id};
    if (e.type === "task.assign") state.tasks[e.payload.task_id] = {status:"assigned",worker_id:id,event_id:e.event_id};
    if (e.type === "task.start") state.tasks[e.payload.task_id] = {...state.tasks[e.payload.task_id],status:"running",started_by:id};
    if (e.type === "task.result") state.tasks[e.payload.task_id] = {...state.tasks[e.payload.task_id],status:"result",result_ref:e.payload.result_ref,completed_by:id};
    if (e.type === "task.fail") state.tasks[e.payload.task_id] = {...state.tasks[e.payload.task_id],status:"failed",failure_code:e.payload.failure_code};
    if (e.type === "worker.verify") state.verifications.push({worker_id:id,...e.payload,event_id:e.event_id});
    if (e.type === "merge.gate") state.merge_gates.push({...e.payload,event_id:e.event_id});
  }
  return state;
}

export function exportJSONL(events) { return events.map(e=>canonicalize(e)).join("\n") + (events.length ? "\n" : ""); }
export async function importJSONL(text, options) {
  const events = text.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
  const verification = await verifyChain(events, options);
  if (!verification.valid) throw new Error("Ledger import rejected: "+verification.reason+" at index "+verification.index);
  return {events,verification,projection:projectLedger(events)};
}

/** Single-writer append. IndexedDB transaction checks head to reject stale writers. */
export class IndexedDbLedger {
  constructor({dbName="heavenzfire-legion-ledger",ledgerId,writerId}) {
    if (!ledgerId || !writerId) throw new TypeError("ledgerId and writerId required");
    this.dbName=dbName; this.ledgerId=ledgerId; this.writerId=writerId; this.queue=Promise.resolve();
  }
  async open() {
    if (!globalThis.indexedDB) throw new Error("IndexedDB unavailable");
    if (this.db) return this.db;
    this.db = await new Promise((resolve,reject)=>{
      const req=indexedDB.open(this.dbName,1);
      req.onupgradeneeded=()=>{const db=req.result;
        if(!db.objectStoreNames.contains("events")) db.createObjectStore("events",{keyPath:["ledger_id","sequence"]});
        if(!db.objectStoreNames.contains("heads")) db.createObjectStore("heads",{keyPath:"ledger_id"});
      };
      req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);
    });
    return this.db;
  }
  async readAll() {
    const db=await this.open();
    return new Promise((resolve,reject)=>{const tx=db.transaction("events","readonly");const req=tx.objectStore("events").getAll();
      req.onsuccess=()=>resolve(req.result.filter(e=>e.ledger_id===this.ledgerId).sort((a,b)=>a.sequence-b.sequence).map(({sequence,...e})=>e));
      req.onerror=()=>reject(req.error);});
  }
  append(input) {
    const run=()=>this.#append(input);
    const result=this.queue.then(run,run);
    this.queue=result.catch(()=>{});
    return result;
  }
  async #append(input) {
    const db=await this.open();
    const head=await new Promise((resolve,reject)=>{const tx=db.transaction("heads","readonly");const r=tx.objectStore("heads").get(this.ledgerId);r.onsuccess=()=>resolve(r.result??null);r.onerror=()=>reject(r.error);});
    const sequence=(head?.sequence??0)+1, lamport=(head?.lamport??0)+1, prevHash=head?.hash??GENESIS;
    const event=await buildEvent({...input,ledger_id:this.ledgerId},{prevHash,sequence,lamport,writerId:this.writerId});
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(["events","heads"],"readwrite"), heads=tx.objectStore("heads");
      const check=heads.get(this.ledgerId);
      check.onsuccess=()=>{
        const current=check.result??null;
        if ((current?.hash??GENESIS)!==prevHash || (current?.sequence??0)!==sequence-1) {tx.abort();reject(new Error("STALE_HEAD: concurrent writer; reload and retry"));return;}
        tx.objectStore("events").add({...event,sequence});
        heads.put({ledger_id:this.ledgerId,sequence,lamport,hash:event.hash,writer_id:this.writerId});
      };
      tx.oncomplete=()=>resolve(event); tx.onerror=()=>reject(tx.error); tx.onabort=()=>reject(tx.error??new Error("append aborted"));
    });
  }
  async export() { return exportJSONL(await this.readAll()); }
  async verify() { return verifyChain(await this.readAll(),{expectedLedgerId:this.ledgerId}); }
}
