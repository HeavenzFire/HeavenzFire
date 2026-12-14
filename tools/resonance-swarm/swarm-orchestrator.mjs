import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, open } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const MODEL = process.env.HF_SWARM_MODEL || 'qwen2.5:3b';
const OLLAMA = process.env.HF_OLLAMA_URL || 'http://127.0.0.1:11434';
const STATE = process.env.HF_SWARM_STATE_DIR || path.join(os.homedir(), 'AppData', 'Local', 'HeavenzFire', 'ResonanceSwarm');
const LEDGER = path.join(STATE, 'evidence-ledger.jsonl');
const MAX_LOGICAL = Math.max(3, Math.min(32, Number(process.env.HF_SWARM_MAX_WORKERS || 12)));
const MODEL_BYTES = Number(process.env.HF_SWARM_MODEL_BYTES || 2.35 * 1024 ** 3);
const OS_RESERVE = Number(process.env.HF_SWARM_OS_RESERVE_BYTES || 768 * 1024 ** 2);
const TRUSTED = new Set(['file']);
const sha = s => createHash('sha256').update(s).digest('hex');

function parseJson(s) {
  const t = String(s || '').replace(/^```json\s*/i, '').replace(/\s*```$/, '').trim();
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('worker did not return JSON');
  return JSON.parse(t.slice(a, b + 1));
}
export function resourceSnapshot() {
  const free = os.freemem(), cpu = Math.max(1, os.cpus().length);
  const slots = Math.floor(Math.max(0, free - OS_RESERVE) / MODEL_BYTES);
  return { logicalProcessors: cpu, totalMemoryBytes: os.totalmem(), availableMemoryBytes: free,
    modelMemoryBudgetBytes: MODEL_BYTES, osReserveBytes: OS_RESERVE,
    inferenceConcurrency: Math.max(0, Math.min(cpu - 1, slots, MAX_LOGICAL)) };
}
export class EvidenceLedger {
  constructor(file = LEDGER) { this.file = file; this.events = []; this.head = '0'.repeat(64); this.appendTail = Promise.resolve(); }
  async open() {
    await mkdir(path.dirname(this.file), { recursive: true });
    let raw = '';
    try { raw = await readFile(this.file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    for (const line of raw.split(/\r?\n/).filter(Boolean)) {
      const event = JSON.parse(line), hash = event.hash;
      const body = { seq:event.seq, at:event.at, type:event.type, prevHash:event.prevHash, data:event.data };
      if (body.seq !== this.events.length + 1 || body.prevHash !== this.head || sha(JSON.stringify(body)) !== hash) throw new Error('ledger integrity failure');
      this.events.push(event); this.head = hash;
    }
    return this;
  }
  append(type, data) {
    const write = async () => {
      const body = { seq:this.events.length + 1, at:new Date().toISOString(), type, prevHash:this.head, data };
      const event = Object.assign({}, body, { hash:sha(JSON.stringify(body)) });
      const h = await open(this.file, 'a');
      try { await h.write(JSON.stringify(event) + '\n'); await h.sync(); } finally { await h.close(); }
      this.events.push(event); this.head = event.hash; return event;
    };
    const pending = this.appendTail.then(write, write);
    this.appendTail = pending.catch(() => {});
    return pending;
  }  evidence(id) { const e = this.events.find(x => x.type === 'evidence_captured' && x.data.id === id); return e ? e.data : null; }
  evidenceFor(ids) { return (ids || []).map(id => this.evidence(id)).filter(Boolean); }
}
export class WorkerPool {
  constructor(opts = {}) {
    this.concurrency = opts.concurrency === undefined ? resourceSnapshot().inferenceConcurrency : opts.concurrency;
    this.maxLogical = opts.maxLogical || MAX_LOGICAL;
    const initial = opts.initial || 3;
    this.workers = Array.from({ length:Math.min(initial, this.maxLogical) }, (_, i) => ({
      id:'worker-' + String(i + 1).padStart(3, '0'), role:['proposer','verifier-a','verifier-b'][i] || 'general'
    }));
    this.active = 0; this.waiters = []; this.proposalCursor = 0; this.verifierCursor = 0;
  }
  get executable() { return this.concurrency > 0 ? this.workers.length : 0; }
  nextProposer() { const w = this.workers[this.proposalCursor % this.workers.length]; this.proposalCursor++; return w; }
  selectVerifiers(proposerId) {
    const candidates = this.workers.filter(w => w.id !== proposerId);
    if (candidates.length < 2) return [];
    const start = this.verifierCursor % candidates.length; this.verifierCursor++;
    return [candidates[start], candidates[(start + 1) % candidates.length]];
  }
  worker(role, exclude = []) {
    return this.workers.find(w => w.role === role && !exclude.includes(w.id)) ||
      this.workers.find(w => !exclude.includes(w.id));
  }
  async run(worker, fn) {
    if (!this.concurrency) throw new Error('resource gate closed: no safe Ollama inference slot');
    if (this.active < this.concurrency) this.active++; else await new Promise(resolve => this.waiters.push(resolve));

    try { return await fn(worker); } finally { const next = this.waiters.shift(); if (next) next(); else this.active--; }
  }
  async grow(gate) {
    if (!gate.consensus || gate.evidenceCount < 1 || this.workers.length >= this.maxLogical || !this.concurrency) return null;
    const w = { id:'worker-' + String(this.workers.length + 1).padStart(3, '0'), role:'general' };
    this.workers.push(w); return w;
  }
}
export class TaskQueue {
  constructor(ledger, opts = {}) {
    this.ledger = ledger; this.maxPending = opts.maxPending || 128;
    this.maxAttempts = opts.maxAttempts || 3; this.leaseMs = opts.leaseMs || 120000; this.tasks = new Map();
  }
  async open() {
    for (const event of this.ledger.events) {
      const d = event.data;
      if (event.type === 'task_enqueued') this.tasks.set(d.task.id, Object.assign({}, d.task, {status:'pending', attempts:0}));
      if (event.type === 'task_claimed' && this.tasks.has(d.taskId)) {
        const t=this.tasks.get(d.taskId); Object.assign(t,{status:'running',attempts:d.attempt,leaseToken:d.leaseToken,leaseUntil:d.leaseUntil});
      }
      if (event.type === 'task_lease_renewed' && this.tasks.has(d.taskId)) { const t=this.tasks.get(d.taskId); if(t.status==='running' && t.leaseToken===d.leaseToken) t.leaseUntil=d.leaseUntil; }
      if (event.type === 'task_completed' && this.tasks.has(d.taskId)) {
        const t=this.tasks.get(d.taskId); t.status='completed'; t.result=d.result; delete t.leaseToken; delete t.leaseUntil;
      }
      if (event.type === 'task_failed' && this.tasks.has(d.taskId)) {
        const t=this.tasks.get(d.taskId); t.status=d.retry?'pending':'failed'; t.lastError=d.error; delete t.leaseToken; delete t.leaseUntil;
      }
      if (event.type === 'task_requeued' && this.tasks.has(d.taskId)) {
        const t=this.tasks.get(d.taskId); t.status='pending'; delete t.leaseToken; delete t.leaseUntil;
      }
    }
    for (const t of this.tasks.values()) {
      if (t.status === 'running' && Number(t.leaseUntil) <= Date.now()) {
        await this.ledger.append('task_requeued',{taskId:t.id,reason:'lease-expired'});
        t.status='pending'; delete t.leaseToken; delete t.leaseUntil;
      }
    }
    return this;
  }
  get pendingCount() { return [...this.tasks.values()].filter(t=>t.status==='pending').length; }
  get runningCount() { return [...this.tasks.values()].filter(t=>t.status==='running').length; }
  async enqueue(task) {
    if (!task || !task.id || !task.prompt) throw new Error('task id and prompt are required');
    if (this.tasks.has(task.id)) return this.tasks.get(task.id);
    if (this.pendingCount >= this.maxPending) throw new Error('task queue capacity reached');
    const item={id:task.id,prompt:task.prompt,evidenceIds:task.evidenceIds||[]};
    await this.ledger.append('task_enqueued',{task:item});
    const stored=Object.assign({},item,{status:'pending',attempts:0}); this.tasks.set(item.id,stored); return stored;
  }
  async claim(workerId) {
    for (const t of this.tasks.values()) {
      if (t.status!=='pending') continue;
      const leaseToken=randomUUID(), leaseUntil=Date.now()+this.leaseMs, attempt=t.attempts+1;
      await this.ledger.append('task_claimed',{taskId:t.id,workerId,leaseToken,leaseUntil,attempt});
      Object.assign(t,{status:'running',attempts:attempt,leaseToken,leaseUntil}); return Object.assign({},t);
    }
    return null;
  }
  async renew(taskId,leaseToken) {
    const t=this.tasks.get(taskId);
    if (!t || t.status!=='running' || t.leaseToken!==leaseToken) throw new Error('task lease mismatch on renewal');
    const leaseUntil=Date.now()+this.leaseMs;
    await this.ledger.append('task_lease_renewed',{taskId,leaseToken,leaseUntil});
    t.leaseUntil=leaseUntil; return leaseUntil;
  }
  async complete(taskId,leaseToken,result) {
    const t=this.tasks.get(taskId);
    if (!t || t.status!=='running' || t.leaseToken!==leaseToken) throw new Error('task lease mismatch on completion');
    await this.ledger.append('task_completed',{taskId,leaseToken,result});
    t.status='completed'; t.result=result; delete t.leaseToken; delete t.leaseUntil;
  }
  async fail(taskId,leaseToken,error) {
    const t=this.tasks.get(taskId);
    if (!t || t.status!=='running' || t.leaseToken!==leaseToken) throw new Error('task lease mismatch on failure');
    const retry=t.attempts<this.maxAttempts;
    await this.ledger.append('task_failed',{taskId,leaseToken,attempt:t.attempts,retry,error:String(error).slice(0,2000)});
    t.status=retry?'pending':'failed'; t.lastError=String(error); delete t.leaseToken; delete t.leaseUntil;
  }
}
async function ollamaChat(messages) {
  const r = await fetch(OLLAMA + '/api/chat', { method:'POST', headers:{'content-type':'application/json'},
    body:JSON.stringify({model:MODEL, stream:false, format:'json', options:{temperature:0.1}, messages}),
    signal:AbortSignal.timeout(Number(process.env.HF_SWARM_TIMEOUT_MS || 120000)) });
  if (!r.ok) throw new Error('Ollama HTTP ' + r.status + ': ' + await r.text());
  const payload = await r.json();
  return payload.message && payload.message.content ? payload.message.content : '';
}
async function captureEvidence(ledger, input) {
  if (!TRUSTED.has(input.sourceType)) throw new Error('untrusted evidence source: ' + input.sourceType);
  const content = String(input.content || '');
  if (!content || content.length > 128000) throw new Error('evidence content must be 1..128000 characters');
  const digest = sha(content), id = 'ev-' + digest.slice(0, 20);
  const data = { id, sourceType:input.sourceType, locator:String(input.locator || '').slice(0, 1024),
    sha256:digest, bytes:Buffer.byteLength(content), content, metadata:input.metadata || {} };
  await ledger.append('evidence_captured', data); return data;
}
export async function captureFileEvidence(ledger, filePath) {
  const resolved = path.resolve(filePath);
  const content = await readFile(resolved, 'utf8');
  return captureEvidence(ledger, {sourceType:'file', locator:resolved, content, metadata:{captureMethod:'filesystem-read'}});
}
export function evaluateConsensus(votes, proposerId, evidence, proposalEvidenceIds = []) {
  const ids = new Set(votes.map(v => v.workerId));
  const quorum = votes.length >= 2 && ids.size === votes.length && !ids.has(proposerId) &&
    votes.every(v => v.decision === 'accept' && Number(v.confidence) >= 0.85 && Array.isArray(v.unsupportedClaims) && v.unsupportedClaims.length === 0);
  const validEvidence = evidence.length > 0 &&
    evidence.every(e => TRUSTED.has(e.sourceType) && e.sha256 === sha(e.content));
  const proposalEvidenceValid = proposalEvidenceIds.length > 0 && proposalEvidenceIds.every(id => evidence.some(e => e.id === id));
  const agreement = votes.length >= 2 && votes.every(v => v.decision === votes[0].decision);
  const confidence = votes.length ? votes.reduce((n,v) => n + Number(v.confidence || 0), 0) / votes.length : 0;
  const resonanceScore = 0.5 * Number(agreement) + 0.3 * Number(validEvidence) + 0.2 * confidence;
  return { accepted:quorum && validEvidence && proposalEvidenceValid && resonanceScore >= 0.97, agreement, proposalEvidenceValid, resonanceScore, verifierCount:ids.size, evidenceCount:evidence.length,
    confidence,
    reasons:[!quorum && 'independent verifier quorum not met', !validEvidence && 'verified evidence requirement not met', !proposalEvidenceValid && 'proposal cited no valid evidence IDs', resonanceScore < 0.97 && 'resonance score below 0.97'].filter(Boolean) };
}
export async function runTask(input) {
  const task = input.task, ledger = input.ledger, pool = input.pool, chat = input.chat || ollamaChat;
  if (!task || !task.prompt) throw new Error('task.prompt is required');
  const evidence = ledger.evidenceFor(task.evidenceIds || []);
  const proposer = pool.nextProposer();
  if (!proposer) throw new Error('no proposer worker available');
  const proposalText = await pool.run(proposer, () => chat([
    {role:'system', content:'Return JSON only: {"proposal":"...","claims":["..."],"evidenceIds":["..."]}. Never invent evidence IDs. Separate facts from hypotheses.'},
    {role:'user', content:JSON.stringify({task:task.prompt, evidence})}
  ]));
  const proposal = parseJson(proposalText), votes = [];
  const proposalEvidenceIds = Array.isArray(proposal.evidenceIds) ? proposal.evidenceIds : [];
  for (const verifier of pool.selectVerifiers(proposer.id)) {


    const reviewText = await pool.run(verifier, () => chat([
      {role:'system', content:'You are an adversarial independent verifier. You did not write the proposal. Return JSON only: {"decision":"accept|reject|abstain","confidence":0.0,"reasons":["..."],"unsupportedClaims":["..."]}. Accept only claims directly supported by supplied evidence.'},
      {role:'user', content:JSON.stringify({task:task.prompt, proposal, evidence})}
    ]));
    votes.push(Object.assign({workerId:verifier.id}, parseJson(reviewText)));
  }
  const consensus = evaluateConsensus(votes, proposer.id, evidence, proposalEvidenceIds), taskId = task.id || randomUUID();
  await ledger.append('task_reviewed', {taskId, proposerId:proposer.id, proposal, votes, consensus});
  const growth = await pool.grow({consensus:consensus.accepted, evidenceCount:consensus.evidenceCount});
  if (growth) await ledger.append('worker_growth', {workerId:growth.id, gate:'independent-consensus+verified-evidence',
    verifierIds:votes.map(v => v.workerId), evidenceIds:evidence.map(e => e.id)});
  return {proposerId:proposer.id, proposal, votes, consensus, growth, workers:pool.workers.length, inferenceConcurrency:pool.concurrency};
}
async function main() {
  const ledger = await new EvidenceLedger().open(), queue = await new TaskQueue(ledger).open();
  const pool = new WorkerPool(), snapshot = resourceSnapshot();
  await ledger.append('runtime_snapshot', Object.assign({model:MODEL}, snapshot));
  const prompt = process.env.HF_SWARM_TASK || process.argv.slice(2).join(' ');
  const evidenceIds = (process.env.HF_SWARM_EVIDENCE_IDS || '').split(',').filter(Boolean);
  const capturePath = process.env.HF_SWARM_CAPTURE_FILE;
  if (capturePath) {

    const captured = await captureFileEvidence(ledger, capturePath);
    evidenceIds.push(captured.id);
  }
  if (prompt) await queue.enqueue({id:randomUUID(), prompt, evidenceIds});
  if (!prompt && queue.pendingCount === 0) {
    const status = queue.runningCount ? 'waiting-on-leases' : 'ready';
    console.log(JSON.stringify({status, model:MODEL, resources:snapshot, logicalWorkers:pool.workers.length,
      executableWorkers:pool.executable, pendingTasks:queue.pendingCount, runningTasks:queue.runningCount, ledger:LEDGER}, null, 2));
    return;
  }
  if (!pool.concurrency) {
    console.log(JSON.stringify({status:'resource-gated', reason:'Insufficient free RAM for safe qwen2.5:3b inference',
      resources:snapshot, logicalWorkers:pool.workers.length, executableWorkers:0, pendingTasks:queue.pendingCount}, null, 2));
    process.exitCode = 3; return;
  }
  const results = [];
  while (queue.pendingCount > 0) {
    const batch = [];
    for (let i=0; i<pool.concurrency; i++) {
      const claimed = await queue.claim('swarm-scheduler');
      if (!claimed) break;
      batch.push(claimed);
    }
    if (!batch.length) break;
    const batchResults = await Promise.all(batch.map(async claimed => {
      const heartbeat = setInterval(() => queue.renew(claimed.id, claimed.leaseToken).catch(e => process.stderr.write('lease renewal failed: ' + e.message + '\n')), Math.max(5000, Math.floor(queue.leaseMs / 3)));
      try {
        const result = await runTask({task:claimed, ledger, pool});
        await queue.complete(claimed.id, claimed.leaseToken, result);
        return {taskId:claimed.id, status:result.consensus.accepted ? 'verified' : 'abstain', result};
      } catch (error) {
        await queue.fail(claimed.id, claimed.leaseToken, error.message);
        return {taskId:claimed.id, status:'failed', error:error.message};
      } finally { clearInterval(heartbeat); }
    }));
    results.push(...batchResults);
    if (batchResults.some(r => r.status === 'failed')) break;
  }
  const accepted = results.length > 0 && results.every(r => r.status === 'verified');
  console.log(JSON.stringify({status:accepted ? 'verified' : 'processed', results,
    logicalWorkers:pool.workers.length, inferenceConcurrency:pool.concurrency,
    pendingTasks:queue.pendingCount, runningTasks:queue.runningCount, ledger:LEDGER}, null, 2));
}
if (process.argv[1] && process.argv[1].endsWith('swarm-orchestrator.mjs')) main().catch(e => { console.error(e.stack || e); process.exitCode = 1; });