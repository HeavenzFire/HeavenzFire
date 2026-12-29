'use strict';

const { createHash } = require('node:crypto');

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function stateHash(value) {
  return createHash('sha256').update(canonical(value)).digest('hex');
}

function decisionFor({ smokePassed, healthPassed, errorBudgetRemaining, minimumErrorBudgetRemaining }) {
  return smokePassed && healthPassed && Number.isFinite(errorBudgetRemaining)
    && errorBudgetRemaining >= minimumErrorBudgetRemaining ? 'PROMOTE' : 'ROLLBACK';
}

async function runPostMergeCanary(adapter, options) {
  if (!adapter || !options || !options.previousKnownGoodCommit || !options.candidateCommit) {
    throw new TypeError('adapter, previousKnownGoodCommit, and candidateCommit are required');
  }
  for (const name of ['captureSnapshot', 'restoreSnapshot', 'getState', 'runSmokeTests', 'getHealth', 'getErrorBudget', 'promote', 'rollbackCommit']) {
    if (typeof adapter[name] !== 'function') throw new TypeError('adapter.' + name + ' must be a function');
  }

  const previousSnapshot = await adapter.captureSnapshot();
  const beforeHash = stateHash(await adapter.getState());
  const events = [];
  const audit = async (type, details = {}) => {
    const event = { sequence: events.length + 1, type, ...details };
    events.push(event);
    if (typeof adapter.audit === 'function') await adapter.audit(event);
  };

  await audit('canary_started', {
    previousKnownGoodCommit: options.previousKnownGoodCommit,
    candidateCommit: options.candidateCommit,
    baselineStateHash: beforeHash
  });

  let smokePassed = false;
  let healthPassed = false;
  let errorBudgetRemaining = Number.NaN;
  let failureReason = null;

  try {
    const smoke = await adapter.runSmokeTests();
    smokePassed = smoke === true || (smoke && smoke.passed === true);
    if (!smokePassed) failureReason = 'smoke_tests_failed';

    const health = await adapter.getHealth();
    healthPassed = health === true || (health && health.healthy === true);
    if (!healthPassed && !failureReason) failureReason = 'health_check_failed';

    const budget = await adapter.getErrorBudget();
    errorBudgetRemaining = typeof budget === 'number' ? budget : budget && budget.remaining;
    if ((!Number.isFinite(errorBudgetRemaining) || errorBudgetRemaining < options.minimumErrorBudgetRemaining)
      && !failureReason) failureReason = 'error_budget_below_minimum';
  } catch (error) {
    failureReason = 'canary_probe_exception';
  }

  const decision = decisionFor({
    smokePassed,
    healthPassed,
    errorBudgetRemaining,
    minimumErrorBudgetRemaining: options.minimumErrorBudgetRemaining
  });

  if (decision === 'PROMOTE') {
    await adapter.promote(options.candidateCommit);
    await audit('canary_promoted', { candidateCommit: options.candidateCommit, decision });
    return {
      decision,
      candidateCommit: options.candidateCommit,
      previousKnownGoodCommit: options.previousKnownGoodCommit,
      baselineStateHash: beforeHash,
      finalStateHash: stateHash(await adapter.getState()),
      smokePassed,
      healthPassed,
      errorBudgetRemaining,
      failureReason: null,
      rollbackStateRestored: false,
      events
    };
  }

  await audit('canary_rollback_triggered', { candidateCommit: options.candidateCommit, decision, failureReason });
  await adapter.restoreSnapshot(previousSnapshot);
  const restoredHash = stateHash(await adapter.getState());
  const rollbackStateRestored = restoredHash === beforeHash;
  if (!rollbackStateRestored) {
    await audit('canary_rollback_state_mismatch', { expectedStateHash: beforeHash, actualStateHash: restoredHash });
    throw new Error('rollback state hash mismatch; promotion blocked');
  }
  await adapter.rollbackCommit(options.previousKnownGoodCommit);
  await audit('canary_rolled_back', {
    previousKnownGoodCommit: options.previousKnownGoodCommit,
    restoredStateHash: restoredHash
  });

  return {
    decision,
    candidateCommit: options.candidateCommit,
    previousKnownGoodCommit: options.previousKnownGoodCommit,
    baselineStateHash: beforeHash,
    finalStateHash: restoredHash,
    smokePassed,
    healthPassed,
    errorBudgetRemaining: Number.isFinite(errorBudgetRemaining) ? errorBudgetRemaining : null,
    failureReason,
    rollbackStateRestored,
    events
  };
}

module.exports = { canonical, stateHash, decisionFor, runPostMergeCanary };
