const DB_NAME = 'hf-sophia-ledger';
const DB_VERSION = 1;
const DOMAIN = 'HF-SOPHIA-LEDGER-v1\n';

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
  }
  return value;
}

function canonical(value) { return JSON.stringify(stable(value)); }

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IDB_REQUEST_FAILED'));
  });
}

export class LedgerAdapter {
  #dbPromise;
  #tail = Promise.resolve();

  constructor({ indexedDBImpl = indexedDB, cryptoImpl = crypto } = {}) {
    this.indexedDB = indexedDBImpl;
    this.crypto = cryptoImpl;
    this.#dbPromise = new Promise((resolve, reject) => {
      const request = this.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('events')) db.createObjectStore('events', { keyPath: 'seq' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IDB_OPEN_FAILED'));
    });
  }

  append(event) {
    const operation = this.#tail.then(() => this.#appendOne(event));
    this.#tail = operation.catch(() => {});
    return operation;
  }

  async #appendOne(event) {
    if (!event || typeof event !== 'object' || Array.isArray(event)) throw new TypeError('INVALID_LEDGER_EVENT');
    if (event.schema !== 'heavenzfire.ledger.event.v1') throw new TypeError('LEDGER_SCHEMA_MISMATCH');
    const db = await this.#dbPromise;
    const readTx = db.transaction('meta', 'readonly');
    const head = await requestResult(readTx.objectStore('meta').get('head'));
    const seq = (head?.seq || 0) + 1;
    const previousHash = head?.hash || '0'.repeat(64);
    const base = { ...event, seq, previousHash };
    delete base.hash;
    const bytes = new TextEncoder().encode(DOMAIN + canonical(base));
    const digest = await this.crypto.subtle.digest('SHA-256', bytes);
    const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const record = { ...base, hash };

    const tx = db.transaction(['events', 'meta'], 'readwrite');
    tx.objectStore('events').add(record);
    tx.objectStore('meta').put({ key: 'head', seq, hash });
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error('IDB_COMMIT_FAILED'));
      tx.onabort = () => reject(tx.error || new Error('IDB_COMMIT_ABORTED'));
    });
    return record;
  }

  async list({ afterSeq = 0, limit = 500 } = {}) {
    const db = await this.#dbPromise;
    const tx = db.transaction('events', 'readonly');
    const store = tx.objectStore('events');
    const range = IDBKeyRange.lowerBound(afterSeq, true);
    const rows = await requestResult(store.getAll(range, Math.max(1, Math.min(limit, 2000))));
    return rows;
  }

  async head() {
    const db = await this.#dbPromise;
    const tx = db.transaction('meta', 'readonly');
    return (await requestResult(tx.objectStore('meta').get('head'))) || { seq: 0, hash: '0'.repeat(64) };
  }
}
