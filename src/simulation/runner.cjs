'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createRng, normalizeEvents, hashState } = require('./deterministic.cjs');
const { compareFrames } = require('./visual-diff.cjs');

const HARNESS_VERSION = '1.0.0';

function validateAdapter(adapter) {
  const required = ['create', 'step', 'snapshot'];
  const missing = required.filter(key => typeof adapter?.[key] !== 'function');
  if (missing.length) throw new TypeError(`Scene adapter missing required methods: ${missing.join(', ')}`);
}

async function executeRun(options) {
  const { adapter, seed = 1, ticks = 600, fixedDelta = 1 / 60, events = [], scenario = 'default', captureEvery = 0, artifactsDir } = options || {};
  validateAdapter(adapter);
  if (!Number.isSafeInteger(ticks) || ticks < 0) throw new RangeError('ticks must be a non-negative integer');
  if (!(fixedDelta > 0) || !Number.isFinite(fixedDelta)) throw new RangeError('fixedDelta must be a positive finite number');
  if (!Number.isSafeInteger(seed)) throw new RangeError('seed must be a safe integer');
  if (captureEvery && (!Number.isSafeInteger(captureEvery) || captureEvery < 1)) throw new RangeError('captureEvery must be a positive integer');
  const orderedEvents = normalizeEvents(events), rng = createRng(seed), checkpoints = [], screenshots = [];
  if (orderedEvents.some(event => event.tick >= ticks)) throw new RangeError(`Replay event tick must be less than requested ticks (${ticks})`);
  if (orderedEvents.length && typeof adapter.dispatch !== 'function') throw new TypeError('Scene adapter must implement dispatch when replay events are supplied');
  const started = process.hrtime.bigint();
  let world, eventCursor = 0, status = 'passed', failure = null;
  if (artifactsDir) await fs.mkdir(artifactsDir, { recursive: true });
  try {
    world = await adapter.create({ seed, scenario, rng, fixedDelta });
    for (let tick = 0; tick < ticks; tick++) {
      const atTick = [];
      while (eventCursor < orderedEvents.length && orderedEvents[eventCursor].tick === tick) {
        atTick.push(orderedEvents[eventCursor++]);
      }
      for (const event of atTick) await adapter.dispatch?.(world, event);
      await adapter.step(world, { tick, dt: fixedDelta, rng, events: atTick });
      const state = await adapter.snapshot(world);
      checkpoints.push({ tick, hash: hashState(state) });
      if (captureEvery && tick % captureEvery === 0 && typeof adapter.captureScreenshot === 'function') {
        const frame = await adapter.captureScreenshot(world, { tick, width: options.width, height: options.height });
        screenshots.push({ tick, frame });
        if (artifactsDir && typeof adapter.encodeScreenshot === 'function') {
          const bytes = await adapter.encodeScreenshot(frame);
          await fs.writeFile(path.join(artifactsDir, `frame-${String(tick).padStart(8, '0')}.png`), bytes);
        }
      }
    }
    if (eventCursor !== orderedEvents.length) throw new Error(`Replay contains event beyond requested duration: tick ${orderedEvents[eventCursor].tick} >= ${ticks}`);
  } catch (error) { status = 'failed'; failure = { name: error.name, message: error.message, stack: error.stack }; }
  finally { if (world !== undefined && typeof adapter.dispose === 'function') await adapter.dispose(world); }
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  const finalHash = checkpoints.length ? checkpoints[checkpoints.length - 1].hash : null;
  const report = {
    harnessVersion: HARNESS_VERSION, scenario, seed, ticks, fixedDelta, status, failure,
    finalHash, checkpoints, screenshots: screenshots.map(({ tick, frame }) => ({ tick, width: frame.width, height: frame.height })),
    durationMs: Number(elapsedMs.toFixed(3)), eventsApplied: eventCursor,
    rngFinalState: rng.snapshot()
  };
  if (artifactsDir) await fs.writeFile(path.join(artifactsDir, 'run-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  return report;
}

async function replay(options) {
  const first = await executeRun(options);
  if (first.status !== 'passed') return { deterministic: false, first, second: null, divergence: null };
  const second = await executeRun(options);
  let divergence = null;
  const max = Math.min(first.checkpoints.length, second.checkpoints.length);
  for (let i = 0; i < max; i++) if (first.checkpoints[i].hash !== second.checkpoints[i].hash) { divergence = { tick: first.checkpoints[i].tick, first: first.checkpoints[i].hash, second: second.checkpoints[i].hash }; break; }
  if (!divergence && first.checkpoints.length !== second.checkpoints.length) divergence = { tick: max, reason: 'checkpoint_count_mismatch' };
  return { deterministic: second.status === 'passed' && !divergence && first.finalHash === second.finalHash, first, second, divergence };
}

async function detectFlakes(options) {
  const repetitions = options.repetitions ?? 5;
  if (!Number.isSafeInteger(repetitions) || repetitions < 2 || repetitions > 100) throw new RangeError('repetitions must be between 2 and 100');
  const runs = [];
  for (let i = 0; i < repetitions; i++) runs.push(await executeRun(options));
  const hashes = new Set(runs.filter(x => x.status === 'passed').map(x => x.finalHash));
  const traces = new Set(runs.filter(x => x.status === 'passed').map(x => x.checkpoints.map(c => c.hash).join(':')));
  const statuses = new Set(runs.map(x => x.status));
  const failureSignatures = new Set(runs.filter(x => x.failure).map(x => `${x.failure.name}:${x.failure.message}`));
  let firstDivergence = null;
  const baseline = runs[0];
  for (let runIndex = 1; runIndex < runs.length && !firstDivergence; runIndex++) {
    const candidate = runs[runIndex];
    const limit = Math.min(baseline.checkpoints.length, candidate.checkpoints.length);
    for (let i = 0; i < limit; i++) {
      if (baseline.checkpoints[i].hash !== candidate.checkpoints[i].hash) {
        firstDivergence = { run: runIndex + 1, tick: baseline.checkpoints[i].tick, baselineHash: baseline.checkpoints[i].hash, observedHash: candidate.checkpoints[i].hash };
        break;
      }
    }
    if (!firstDivergence && baseline.checkpoints.length !== candidate.checkpoints.length) firstDivergence = { run: runIndex + 1, tick: limit, reason: 'checkpoint_count_mismatch' };
  }
  const failures = runs.filter(x => x.status !== 'passed').length;
  return { repetitions, flaky: traces.size > 1 || statuses.size > 1 || failureSignatures.size > 1, consistentFailure: failures === repetitions && failureSignatures.size === 1, uniqueFinalStates: hashes.size, uniqueTraces: traces.size, firstDivergence, failures, runs };
}

async function compareVisual(adapter, reference, options = {}) {
  validateAdapter(adapter);
  if (typeof adapter.captureScreenshot !== 'function') throw new TypeError('Scene adapter must implement captureScreenshot for visual comparison');
  const tick = options.tick ?? 0;
  if (!Number.isSafeInteger(tick) || tick < 0) throw new RangeError('Visual comparison tick must be a non-negative integer');
  const fixedDelta = options.fixedDelta ?? 1 / 60;
  if (!(fixedDelta > 0) || !Number.isFinite(fixedDelta)) throw new RangeError('fixedDelta must be a positive finite number');
  const rng = createRng(options.seed ?? 1);
  const world = await adapter.create({ seed: options.seed ?? 1, scenario: options.scenario ?? 'visual-diff', rng, fixedDelta });
  try {
    for (let current = 0; current <= tick; current++) await adapter.step(world, { tick: current, dt: fixedDelta, rng, events: [] });
    const frame = await adapter.captureScreenshot(world, { tick, width: options.width, height: options.height });
    const result = compareFrames(reference, frame, options.tolerance || {});
    if (options.artifactsDir && typeof adapter.encodeScreenshot === 'function') {
      await fs.mkdir(options.artifactsDir, { recursive: true });
      await fs.writeFile(path.join(options.artifactsDir, 'actual.png'), await adapter.encodeScreenshot(frame));
    }
    return result;
  } finally { if (typeof adapter.dispose === 'function') await adapter.dispose(world); }
}

module.exports = { HARNESS_VERSION, executeRun, replay, detectFlakes, compareVisual, validateAdapter };
