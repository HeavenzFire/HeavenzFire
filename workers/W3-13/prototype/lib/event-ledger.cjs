'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
function digest(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
class EventLedger {
  constructor(filePath) { this.filePath = path.resolve(filePath); fs.mkdirSync(path.dirname(this.filePath), { recursive: true }); this.queue = Promise.resolve(); }
  append(event) {
    const run = async () => {
      let previous = '0'.repeat(64);
      if (fs.existsSync(this.filePath)) {
        const lines = fs.readFileSync(this.filePath, 'utf8').split(/\\r?\\n/).filter(Boolean);
        if (lines.length) previous = JSON.parse(lines[lines.length - 1]).integrity.event_hash;
      }
      const unsigned = { schema: 'heavenzfire.event.v1', ...event };
      const eventHash = digest(previous + stable(unsigned));
      const record = { ...unsigned, integrity: { prev_hash: previous, event_hash: eventHash } };
      const fd = fs.openSync(this.filePath, 'a', 0o600);
      try { fs.writeSync(fd, JSON.stringify(record) + '\\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      return record;
    };
    const pending = this.queue.then(run); this.queue = pending.catch(() => {}); return pending;
  }
  static verify(filePath) {
    if (!fs.existsSync(filePath)) return { ok: true, events: 0, head: '0'.repeat(64) };
    const lines = fs.readFileSync(filePath, 'utf8').split(/\\r?\\n/).filter(Boolean); let previous = '0'.repeat(64);
    for (let i=0; i<lines.length; i++) {
      let record; try { record = JSON.parse(lines[i]); } catch { return { ok:false, events:i, error:`invalid_json_line_${i+1}` }; }
      const { integrity, ...unsigned } = record;
      if (!integrity || integrity.prev_hash !== previous) return { ok:false, events:i, error:`previous_hash_mismatch_line_${i+1}` };
      const expected = digest(previous + stable(unsigned));
      if (integrity.event_hash !== expected) return { ok:false, events:i, error:`event_hash_mismatch_line_${i+1}` };
      previous = expected;
    }
    return { ok:true, events:lines.length, head:previous };
  }
}
module.exports = { EventLedger };
