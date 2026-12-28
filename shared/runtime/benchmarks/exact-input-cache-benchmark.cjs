
'use strict';
const { performance } = require('node:perf_hooks');
const crypto = require('node:crypto');

function createExactInputCache({ maxEntries = 1000, maxBytes = 8 * 1024 * 1024 } = {}) {
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 || !Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new RangeError('cache_limits_invalid');
  const entries = new Map(); let bytes = 0;
  function key(input, policyDigest) {
    if (typeof input !== 'string' || typeof policyDigest !== 'string' || !/^[a-f0-9]{64}$/.test(policyDigest)) throw new TypeError('cache_identity_invalid');
    return crypto.createHash('sha256').update(policyDigest).update('\0').update(input).digest('hex');
  }
  return Object.freeze({
    get(input, policyDigest) {
      const k = key(input, policyDigest), item = entries.get(k);
      if (!item) return null;
      entries.delete(k); entries.set(k, item);
      return { value: item.value, outputDigest: item.outputDigest, provenance: item.provenance };
    },
    set(input, policyDigest, value, provenance) {
      if (typeof value !== 'string' || typeof provenance !== 'string' || !provenance.trim()) throw new TypeError('cache_value_or_provenance_invalid');
      const k = key(input, policyDigest), size = Buffer.byteLength(input) + Buffer.byteLength(value) + Buffer.byteLength(provenance);
      if (size > maxBytes) return { stored: false, reason: 'entry_exceeds_cache_limit' };
      if (entries.has(k)) { bytes -= entries.get(k).size; entries.delete(k); }
      entries.set(k, { value, provenance, size, outputDigest: crypto.createHash('sha256').update(value).digest('hex') });
      bytes += size;
      while (entries.size > maxEntries || bytes > maxBytes) {
        const oldest = entries.keys().next().value; bytes -= entries.get(oldest).size; entries.delete(oldest);
      }
      return { stored: true, entries: entries.size, bytes };
    },
    stats() { return { entries: entries.size, bytes, maxEntries, maxBytes }; }
  });
}

async function benchmark({ tasks = 5000, payloadBytes = 2048, rounds = 5 } = {}) {
  const cache = createExactInputCache({ maxEntries: tasks, maxBytes: tasks * (payloadBytes * 2 + 256) });
  const policy = 'a'.repeat(64), input = 'x'.repeat(payloadBytes), output = 'y'.repeat(512);
  const times = [];
  let hits = 0;
  for (let round = 0; round < rounds + 1; round++) {
    const start = performance.now();
    for (let i = 0; i < tasks; i++) {
      const request = input + ':' + (i % 100);
      const found = cache.get(request, policy);
      if (found) { hits++; if (found.outputDigest !== crypto.createHash('sha256').update(output).digest('hex')) throw new Error('cache_digest_mismatch'); }
      else cache.set(request, policy, output, 'synthetic-benchmark-fixture');
    }
    const elapsed = performance.now() - start;
    if (round) times.push(elapsed);
  }
  const sorted = times.slice().sort((a,b)=>a-b);
  return { schema: 'heavenzfire.exact-cache-benchmark.v1', workload: 'synthetic exact-input/policy-digest cache; no inference or network',
    tasksPerRound: tasks, uniqueInputs: 100, measuredRounds: rounds, hitRate: hits / (tasks * (rounds + 1)),
    medianMs: Number(sorted[Math.floor(sorted.length / 2)].toFixed(3)), p95Ms: Number(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * .95) - 1)].toFixed(3)), cache: cache.stats() };
}
if (require.main === module) benchmark().then(x => process.stdout.write(JSON.stringify(x, null, 2) + '\n')).catch(e => { process.stderr.write(e.stack + '\n'); process.exitCode = 1; });
module.exports = { createExactInputCache, benchmark };
