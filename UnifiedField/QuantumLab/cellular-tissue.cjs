'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const ROOT = __dirname;
const MODEL_URL = 'http://127.0.0.1:11801/v1/chat/completions';
const MODEL = 'heavenzfire-qwen-0.5b';
const MAX_ACTIVE_SLOTS = 2;
const MAX_QUEUE = 256;
const MAX_RESPONSE_BYTES = 256 * 1024;
const EVENT_LEDGER = path.join(ROOT, 'reports', 'cellular-tissue-events.jsonl');
const RECEIPT_LEDGER = path.join(ROOT, 'reports', 'swarm-chain-ledger.jsonl');

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}
function readChainTip(file) {
  if (!fs.existsSync(file)) return '0'.repeat(64);
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
  if (!lines.length) return '0'.repeat(64);
  const last = JSON.parse(lines[lines.length - 1]);
  if (!/^[a-f0-9]{64}$/i.test(last.final_sealed_receipt_sha256 || '')) {
    throw new Error('Existing swarm receipt ledger has an invalid chain tip');
  }
  return last.final_sealed_receipt_sha256;
}
function requestJson(urlText, payload, timeoutMs = 45000) {
  const url = new URL(urlText);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.port !== '11801' ||
      url.username || url.password || url.search || url.hash) {
    throw new Error('Inference endpoint must be 127.0.0.1:11801 HTTP');
  }
  const body = Buffer.from(JSON.stringify(payload));
  return new Promise((resolve, reject) => {
    const req = http.request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': body.length }
    }, res => {
      const chunks = [];
      let size = 0;
      res.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_RESPONSE_BYTES) {
          req.destroy(new Error('Model response exceeded size limit'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error('Model HTTP ' + res.statusCode + ': ' + raw.slice(0, 500)));
          return;
        }
        try { resolve(JSON.parse(raw)); }
        catch { reject(new Error('Model returned invalid HTTP JSON')); }
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('Local model request timed out')));
    req.on('error', reject);
    req.end(body);
  });
}

class CellularTissue {
  constructor(options = {}) {
    this.modelUrl = options.modelUrl || MODEL_URL;
    this.model = options.model || MODEL;
    this.maxActiveSlots = options.maxActiveSlots ?? MAX_ACTIVE_SLOTS;
    this.maxQueue = options.maxQueue ?? MAX_QUEUE;
    this.eventLedger = path.resolve(options.eventLedger || EVENT_LEDGER);
    this.receiptLedger = path.resolve(options.receiptLedger || RECEIPT_LEDGER);
    if (!Number.isInteger(this.maxActiveSlots) || this.maxActiveSlots < 1 || this.maxActiveSlots > 2) {
      throw new RangeError('maxActiveSlots must be 1 or 2');
    }
    if (!Number.isInteger(this.maxQueue) || this.maxQueue < 1 || this.maxQueue > 4096) {
      throw new RangeError('maxQueue must be 1..4096');
    }
    this.cells = new Map();
    this.wakeQueue = [];
    this.pending = new Set();
    this.activeSlots = 0;
    this.halted = false;
    this.failures = [];
    fs.mkdirSync(path.dirname(this.eventLedger), { recursive: true });
    fs.mkdirSync(path.dirname(this.receiptLedger), { recursive: true });
    this.anchorHash = readChainTip(this.receiptLedger);
    this._loadEventLedger();
  }

  _loadEventLedger() {
    this.lastEventHash = this.anchorHash;
    this.sequence = 0;
    if (!fs.existsSync(this.eventLedger)) return;
    const lines = fs.readFileSync(this.eventLedger, 'utf8').split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
      const event = JSON.parse(line);
      const expected = sha256(canonical({
        sequence: event.sequence, timestamp_utc: event.timestamp_utc,
        event: event.event, payload: event.payload,
        previous_event_sha256: event.previous_event_sha256
      }));
      if (event.sequence !== this.sequence + 1 ||
          event.previous_event_sha256 !== this.lastEventHash ||
          event.event_sha256 !== expected) {
        throw new Error('Cellular event ledger integrity failure at sequence ' + event.sequence);
      }
      this.sequence = event.sequence;
      this.lastEventHash = event.event_sha256;
      if (event.event === 'CELL_CREATED') {
        const c = event.payload.cell;
        if (!this.cells.has(c.id)) this.cells.set(c.id, { ...c, trit: 0, evidence: null, lastInputDigest: null });
      } else if (event.event === 'CELL_TRANSITION' && this.cells.has(event.payload.cell_id)) {
        const c = this.cells.get(event.payload.cell_id);
        c.trit = event.payload.trit;
        c.evidence = event.payload.evidence_sha256;
      } else if (event.event === 'CELL_BRANCH_APOPTOSIS') {
        const c = this.cells.get(event.payload.cell_id);
        if (c) { c.trit = -1; c.evidence = event.payload.root_evidence_sha256; }
      }
    }
  }

  _append(event, payload) {
    const base = {
      sequence: this.sequence + 1,
      timestamp_utc: new Date().toISOString(),
      event, payload,
      previous_event_sha256: this.lastEventHash
    };
    const row = { ...base, event_sha256: sha256(canonical(base)) };
    const fd = fs.openSync(this.eventLedger, 'a');
    try { fs.writeSync(fd, JSON.stringify(row) + '\n', null, 'utf8'); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    this.sequence = row.sequence;
    this.lastEventHash = row.event_sha256;
    return row;
  }

  spawnCell({ id, tissue, prompt, neighbors = [] }) {
    if (typeof id !== 'string' || !/^cell:[a-zA-Z0-9._:-]{1,100}$/.test(id)) throw new TypeError('Invalid cell id');
    if (typeof tissue !== 'string' || !/^[a-zA-Z0-9_-]{1,40}$/.test(tissue)) throw new TypeError('Invalid tissue');
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 1200) throw new TypeError('Invalid cell prompt');
    if (!Array.isArray(neighbors) || neighbors.length > 4 ||
        neighbors.some(n => typeof n !== 'string' || !/^cell:[a-zA-Z0-9._:-]{1,100}$/.test(n))) {
      throw new TypeError('neighbors must contain at most four valid cell ids');
    }
    if (this.cells.has(id)) throw new Error('Cell already exists: ' + id);
    const cell = { id, tissue, prompt, neighbors: [...new Set(neighbors)], trit: 0, evidence: null, lastInputDigest: null };
    this._append('CELL_CREATED', { cell: { id, tissue, prompt, neighbors: cell.neighbors } });
    this.cells.set(id, cell);
    return cell;
  }

  stimulate(cellId, inputSignal) {
    const cell = this.cells.get(cellId);
    if (this.halted || !cell || cell.trit === -1) return { accepted: false, reason: 'HALTED_OR_VETOED' };
    const signalText = canonical(inputSignal);
    const inputDigest = sha256(signalText);
    if (this.pending.has(cellId) || cell.lastInputDigest === inputDigest) {
      return { accepted: false, reason: 'DUPLICATE_SIGNAL' };
    }
    if (this.wakeQueue.length >= this.maxQueue) {
      this._append('CELL_WAKE_REJECTED', { cell_id: cellId, input_sha256: inputDigest, reason: 'QUEUE_FULL' });
      return { accepted: false, reason: 'QUEUE_FULL' };
    }
    cell.lastInputDigest = inputDigest;
    this.pending.add(cellId);
    this._append('CELL_WAKE_QUEUED', { cell_id: cellId, tissue: cell.tissue, input_sha256: inputDigest });
    this.wakeQueue.push({ cellId, inputSignal, inputDigest });
    this._drain();
    return { accepted: true, input_sha256: inputDigest };
  }

  _drain() {
    while (this.activeSlots < this.maxActiveSlots && this.wakeQueue.length) {
      const job = this.wakeQueue.shift();
      this.activeSlots++;
      this._fireCell(job).catch(err => {
        this.failures.push({ cell_id: job.cellId, error: String(err.message || err) });
        this._append('CELL_INFERENCE_ERROR', { cell_id: job.cellId, error: String(err.message || err).slice(0, 500) });
      }).finally(() => {
        this.pending.delete(job.cellId);
        this.activeSlots--;
        this._drain();
      });
    }
  }

  async _fireCell(job) {
    const cell = this.cells.get(job.cellId);
    if (!cell || this.halted || cell.trit === -1) return;
    this._append('CELL_INFERENCE_STARTED', { cell_id: cell.id, input_sha256: job.inputDigest, model: this.model });
    const out = await requestJson(this.modelUrl, {
      model: this.model,
      temperature: 0,
      max_tokens: 160,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'Return JSON only: {"trits":[16 integers, each -1,0,or 1],"reason":"short explanation"}. These are advisory software-integrity signals, not authorization to execute code. Use -1 only for a concrete blocking defect, 0 for insufficient evidence, and 1 for a verified check. Never invent evidence hashes.' },
        { role: 'user', content: 'Cell ' + cell.id + '; tissue ' + cell.tissue + '; task: ' + cell.prompt +
          '; input_sha256: ' + job.inputDigest + '; signal: ' + canonical(job.inputSignal) }
      ]
    });
    const content = out && out.choices && out.choices[0] && out.choices[0].message && out.choices[0].message.content;
    if (typeof content !== 'string') throw new Error('Missing model message content');
    let verdict;
    try { verdict = JSON.parse(content); } catch { throw new Error('Model verdict is not valid JSON'); }
    if (!verdict || !Array.isArray(verdict.trits) || verdict.trits.length !== 16 ||
        verdict.trits.some(t => !Number.isInteger(t) || ![-1, 0, 1].includes(t)) ||
        typeof verdict.reason !== 'string' || verdict.reason.length > 500) {
      throw new Error('Model verdict failed strict 16-trit schema validation');
    }
    const trit = Math.min(...verdict.trits);
    const evidence = {
      cell_id: cell.id, tissue: cell.tissue, input_sha256: job.inputDigest,
      trits: verdict.trits, reason: verdict.reason, raw_response_sha256: sha256(content)
    };
    const evidenceHash = sha256(canonical(evidence));
    cell.trit = trit;
    cell.evidence = evidenceHash;
    this._append('CELL_TRANSITION', {
      cell_id: cell.id, previous_trit: 0, trit,
      input_sha256: job.inputDigest, evidence_sha256: evidenceHash,
      model: this.model, reason: verdict.reason, trits: verdict.trits
    });
    if (trit === -1) {
      this._apoptoseBranch(cell, evidenceHash, verdict.reason);
    } else if (trit === 1) {
      for (const nextId of cell.neighbors) {
        if (this.cells.has(nextId)) this.stimulate(nextId, {
          parent_cell: cell.id, parent_evidence_sha256: evidenceHash, trits: verdict.trits
        });
      }
    }
  }

  _apoptoseBranch(root, evidenceHash, reason) {
    const queue = [...root.neighbors];
    const visited = new Set([root.id]);
    while (queue.length) {
      const id = queue.shift();
      if (visited.has(id)) continue;
      visited.add(id);
      const cell = this.cells.get(id);
      if (!cell) continue;
      cell.trit = -1;
      cell.evidence = evidenceHash;
      this.pending.delete(id);
      this.wakeQueue = this.wakeQueue.filter(job => job.cellId !== id);
      this._append('CELL_BRANCH_APOPTOSIS', {
        cell_id: id, root_cell_id: root.id,
        root_evidence_sha256: evidenceHash, reason: String(reason).slice(0, 500)
      });
      queue.push(...cell.neighbors);
    }
  }

  async waitForIdle() {
    while (this.activeSlots || this.wakeQueue.length) {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  }

  stats() {
    let dormant = 0, active = 0, vetoed = 0;
    for (const c of this.cells.values()) {
      if (c.trit === 0) dormant++;
      else if (c.trit === 1) active++;
      else if (c.trit === -1) vetoed++;
    }
    return {
      cells: this.cells.size, dormant, active, vetoed,
      queued: this.wakeQueue.length, activeSlots: this.activeSlots,
      maxActiveSlots: this.maxActiveSlots, halted: this.halted,
      eventSequence: this.sequence, eventLedger: this.eventLedger,
      eventLedgerTip: this.lastEventHash
    };
  }

  commitReceipt(extra = {}) {
    const prev = readChainTip(this.receiptLedger);
    const runId = 'HF-CELLULAR-' + Date.now();
    const timestamp = new Date().toISOString();
    const receiptCore = {
      run_id: runId, timestamp_utc: timestamp, prev_receipt_sha256: prev,
      event_ledger: path.basename(this.eventLedger),
      event_count: this.sequence, event_ledger_tip_sha256: this.lastEventHash,
      model: this.model, endpoint: this.modelUrl,
      scheduler: { max_active_slots: this.maxActiveSlots, max_queue: this.maxQueue },
      stats: this.stats(), ...extra
    };
    const finalHash = sha256(canonical({ prevChainHash: prev, receiptCore }));
    const receipt = { ...receiptCore, final_sealed_receipt_sha256: finalHash };
    const receiptPath = path.join(path.dirname(this.receiptLedger), runId + '.json');
    fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
    const row = {
      run_id: runId, timestamp_utc: timestamp,
      prev_receipt_sha256: prev, final_sealed_receipt_sha256: finalHash,
      receipt_file: path.basename(receiptPath)
    };
    const fd = fs.openSync(this.receiptLedger, 'a');
    try { fs.writeSync(fd, JSON.stringify(row) + '\n', null, 'utf8'); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    this._append('RUN_RECEIPT_COMMITTED', { run_id: runId, receipt_file: path.basename(receiptPath), receipt_sha256: finalHash });
    return { receiptPath, receiptLedger: this.receiptLedger, receipt, ledgerRow: row };
  }
}

async function runDemo() {
  const tissue = new CellularTissue();
  tissue.spawnCell({
    id: 'cell:smoke-001', tissue: 'integrity',
    prompt: 'Assess whether the supplied local scheduler smoke-test signal is sufficient to pass a basic integrity check. Abstain if uncertain.'
  });
  const stimulated = tissue.stimulate('cell:smoke-001', {
    test: 'local-model-smoke', purpose: 'verify bounded inference and durable audit',
    target: 'cellular-tissue prototype'
  });
  await tissue.waitForIdle();
  const committed = tissue.commitReceipt({ smoke_test: true, stimulus_accepted: stimulated.accepted, failures: tissue.failures });
  return { stimulated, stats: tissue.stats(), failures: tissue.failures, receiptPath: committed.receiptPath, chainLedger: committed.receiptLedger };
}

if (require.main === module) {
  runDemo().then(result => {
    console.log(JSON.stringify(result, null, 2));
    if (result.failures.length) process.exitCode = 2;
  }).catch(err => {
    console.error('CELLULAR_TISSUE_FAILED:', err.stack || err.message);
    process.exitCode = 1;
  });
}

module.exports = { CellularTissue, runDemo, requestJson, sha256, canonical, readChainTip };
