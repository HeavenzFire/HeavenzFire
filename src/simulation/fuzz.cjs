'use strict';

const { createRng, hashState } = require('./deterministic.cjs');

async function runFuzz(options) {
  const { adapter, seed, scenarios = 100, stepsPerScenario = 250, generateInput, invariants = [] } = options || {};
  if (!adapter || typeof adapter.create !== 'function' || typeof adapter.step !== 'function' || typeof adapter.snapshot !== 'function') throw new TypeError('Fuzz adapter must implement create, step and snapshot');
  if (!Number.isSafeInteger(scenarios) || scenarios < 1 || !Number.isSafeInteger(stepsPerScenario) || stepsPerScenario < 1) throw new RangeError('Scenario and step counts must be positive integers');
  if (typeof generateInput !== 'function') throw new TypeError('generateInput(rng, context) is required');
  const dt = options.dt ?? 1 / 60;
  if (!(dt > 0) || !Number.isFinite(dt)) throw new RangeError('dt must be a positive finite number');
  const rng = createRng(seed), failures = [], results = [];
  for (let scenario = 0; scenario < scenarios; scenario++) {
    const scenarioSeed = rng.nextUint32();
    const random = createRng(scenarioSeed);
    let world, currentTick = -1;
    try {
      world = await adapter.create({ seed: scenarioSeed, scenario });
      for (let tick = 0; tick < stepsPerScenario; tick++) {
        currentTick = tick;
        const input = await generateInput(random, { scenario, tick, seed: scenarioSeed });
        await adapter.step(world, input, { tick, dt, seed: scenarioSeed });
        const state = await adapter.snapshot(world);
        for (const invariant of invariants) {
          const verdict = await invariant.check(state, { world, input, scenario, tick, seed: scenarioSeed });
          if (verdict !== true && verdict !== undefined) throw Object.assign(new Error(typeof verdict === 'string' ? verdict : `Invariant failed: ${invariant.name}`), { invariant: invariant.name || 'unnamed' });
        }
      }
      results.push({ scenario, seed: scenarioSeed, finalHash: hashState(await adapter.snapshot(world)), status: 'passed' });
    } catch (error) {
      const failure = { scenario, seed: scenarioSeed, tick: currentTick, invariant: error.invariant || null, message: error.message, stack: error.stack };
      failures.push(failure); results.push({ scenario, seed: scenarioSeed, status: 'failed', failure });
      if (options.stopOnFailure) break;
    } finally {
      if (world !== undefined && typeof adapter.dispose === 'function') await adapter.dispose(world);
    }
  }
  return { seed, scenariosRequested: scenarios, scenariosRun: results.length, stepsPerScenario, passed: results.filter(x => x.status === 'passed').length, failed: failures.length, failures, results };
}

module.exports = { runFuzz };
