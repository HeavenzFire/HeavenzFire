'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { sha256 } = require('../NativeCore/canonical.cjs');
const { validateInferenceReceipt } = require('./schemas.cjs');
const { TransactionalStore } = require('./transactional-store.cjs');

class InferenceLedger {
  constructor(options = {}) {
    this.ledgerPath = options.ledgerPath || path.join(__dirname, 'inference-ledger.jsonl');
    this.store = options.store || new TransactionalStore(options.storePath || this.ledgerPath + '.txnstore', options.storeOptions);
    this.auditLedger = options.auditLedger || null;
    const existing = this.store.entries('inference:');
    if (!existing.length && fs.existsSync(this.ledgerPath)) {
      const content = fs.readFileSync(this.ledgerPath, 'utf8').trim();
      if (content) for (const line of content.split('\n')) {
        const receipt = JSON.parse(line);
        this._validate(receipt);
        this.store.commit([{ type: 'set', key: 'inference:' + receipt.receiptHash, value: receipt }], { txid: 'inference:' + receipt.receiptHash });
      }
    }
    this._writeMaterializedLedger();
  }
  _validate(receipt) {
    validateInferenceReceipt(receipt);
    const { receiptHash, ...body } = receipt;
    if (sha256(body) !== receiptHash) throw new Error('INFERENCE_RECEIPT_HASH_MISMATCH');
  }
  append(receipt) {
    this._validate(receipt);
    const result = this.store.commit([{ type: 'set', key: 'inference:' + receipt.receiptHash, value: receipt }], { txid: 'inference:' + receipt.receiptHash });
    this._writeMaterializedLedger();
    if (this.auditLedger) this.auditLedger.append({ actor: 'inference-ledger', action: 'inference.receipt', payload: { receiptHash: receipt.receiptHash, provider: receipt.provider || null, model: receipt.model || null, inferenceCount: receipt.inferenceCount ?? 1 } });
    return { ...result, receiptHash: receipt.receiptHash };
  }
  list() {
    return this.store.entries('inference:').map(([, receipt]) => receipt)
      .sort((a, b) => a.timestampUtc.localeCompare(b.timestampUtc) || a.receiptHash.localeCompare(b.receiptHash));
  }
  _writeMaterializedLedger() {
    const rows = this.list();
    const dir = path.dirname(this.ledgerPath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = this.ledgerPath + '.' + process.pid + '.tmp';
    const fd = fs.openSync(tmp, 'w', 0o600);
    try { fs.writeFileSync(fd, rows.map(row => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : '')); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    fs.renameSync(tmp, this.ledgerPath);
    let dirFd;
    try { dirFd = fs.openSync(dir, 'r'); fs.fsyncSync(dirFd); }
    catch (error) { if (!['EINVAL', 'ENOTSUP', 'EISDIR', 'EPERM', 'EACCES'].includes(error.code)) throw error; }
    finally { if (dirFd !== undefined) fs.closeSync(dirFd); }
  }
}
module.exports = { InferenceLedger };
