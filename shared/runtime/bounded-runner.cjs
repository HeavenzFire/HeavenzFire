'use strict';

/**
 * Run independent items through a bounded worker pool.
 *
 * Results preserve input order even when workers finish out of order.
 * A worker failure is isolated to its item and represented as a failed result.
 * This helper is for independent fan-out, not dependency DAGs or resource-aware
 * backend leasing; those schedulers must retain their own admission controls.
 */
const MAX_WORKERS = 64;

async function runBounded(items, limit, worker, options = {}) {
  if (!Array.isArray(items)) throw new TypeError('items must be an array');
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_WORKERS) {
    throw new RangeError('limit must be an integer between 1 and ' + MAX_WORKERS);
  }
  if (typeof worker !== 'function') throw new TypeError('worker must be a function');
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('options must be an object');
  }
  const onActiveChange = typeof options.onActiveChange === 'function'
    ? options.onActiveChange
    : null;
  const results = new Array(items.length);
  let cursor = 0;
  let active = 0;

  function reportActive() {
    if (!onActiveChange) return;
    try { onActiveChange(active); } catch { /* Observability must not break work. */ }
  }

  async function lane() {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      active += 1;
      reportActive();
      try {
        results[index] = await worker(items[index], index);
      } catch (error) {
        results[index] = {
          state: 'failed',
          error: String(error && error.message || error).slice(0, 240)
        };
      } finally {
        active -= 1;
        reportActive();
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return results;
}

module.exports = { MAX_WORKERS, runBounded };
