'use strict';

const { performance } = require('node:perf_hooks');

const DEC_22_REPORTED_BASELINE_MS = 36828;

function percentile(values, p) {
  const sorted = values.slice().sort((a, b) => a - b);
  const index = Math.max(0, Math.ceil(p * sorted.length) - 1);
  return Number(sorted[index].toFixed(3));
}

async function measureRelayRoundTrip({ exchange, samples = 25, clock = () => performance.now(), baselineMs = DEC_22_REPORTED_BASELINE_MS } = {}) {
  if (typeof exchange !== 'function') throw new TypeError('exchange must be an injected relay round-trip function');
  if (!Number.isInteger(samples) || samples < 1 || samples > 1000) throw new TypeError('samples must be an integer from 1 to 1000');
  if (typeof clock !== 'function') throw new TypeError('clock must be a function');
  if (!Number.isFinite(baselineMs) || baselineMs < 0) throw new TypeError('baselineMs must be finite and non-negative');
  const rtts = [];
  for (let sequence = 1; sequence <= samples; sequence++) {
    const started = clock();
    if (!Number.isFinite(started)) throw new TypeError('clock must return finite numbers');
    await exchange({ kind: 'nine-zazo-relay-ping', sequence });
    const finished = clock();
    if (!Number.isFinite(finished) || finished < started) throw new Error('clock_regressed_or_invalid');
    rtts.push(Number((finished - started).toFixed(3)));
  }
  const p50Ms = percentile(rtts, 0.50);
  const p95Ms = percentile(rtts, 0.95);
  return Object.freeze({
    samples,
    rttsMs: Object.freeze(rtts.slice()),
    p50Ms,
    p95Ms,
    baselineMs,
    p50DeltaFromBaselineMs: Number((p50Ms - baselineMs).toFixed(3)),
    p95DeltaFromBaselineMs: Number((p95Ms - baselineMs).toFixed(3)),
    baselineProvenance: 'owner-reported 2026-12-22 reference; not independently remeasured by this harness'
  });
}

module.exports = { measureRelayRoundTrip, DEC_22_REPORTED_BASELINE_MS };
