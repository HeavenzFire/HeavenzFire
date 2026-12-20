'use strict';

// Reproducible sensitivity and dropout/rejoin experiment for the 144-role
// classical phase-coupling simulator. No network or live services are used.
const {
  runSimulation, createSimulation, stepSimulation,
  setNodeAvailability, circularMetrics
} = require('./phase-lock-144.cjs');

const seeds = [1, 7, 42, 73, 777, 2026, 369, 144, 2025, 9999];
const configurations = [
  { coupling: 2, bridgeCount: 72 },
  { coupling: 4, bridgeCount: 12 },
  { coupling: 4, bridgeCount: 72 }
];
const frequencySpreads = [0, 0.05, 0.2];
const maxSteps = 600;
const rows = [];

for (const config of configurations) {
  for (const frequencySpread of frequencySpreads) {
    for (const seed of seeds) {
      const run = runSimulation({
        ...config, seed, frequencySpread, maxSteps,
        coherenceThreshold: 0.98, maxPhaseError: 0.25
      });
      rows.push({
        seed, ...config, frequencySpread,
        converged: run.result.converged,
        convergenceStep: run.result.convergenceStep,
        coherence: run.result.coherence,
        maxPhaseError: run.result.maxPhaseError,
        simulatedDirectedMessages: run.result.simulatedDirectedMessages
      });
    }
  }
}

const groups = [];
for (const config of configurations) {
  for (const frequencySpread of frequencySpreads) {
    const group = rows.filter(row =>
      row.coupling === config.coupling &&
      row.bridgeCount === config.bridgeCount &&
      row.frequencySpread === frequencySpread
    );
    const successes = group.filter(row => row.converged);
    const steps = successes.map(row => row.convergenceStep).sort((a, b) => a - b);
    const medianSteps = steps.length
      ? (steps.length % 2
          ? steps[(steps.length - 1) / 2]
          : (steps[steps.length / 2 - 1] + steps[steps.length / 2]) / 2)
      : null;
    groups.push({
      ...config, frequencySpread, runs: group.length,
      converged: successes.length, convergenceRate: successes.length / group.length,
      medianConvergenceSteps: medianSteps
    });
  }
}

const recoverySeeds = [1, 7, 42, 144, 369, 777];
const offlineCounts = [18, 36, 72];
const recoveryRows = [];
for (const seed of recoverySeeds) {
  for (const offlineCount of offlineCounts) {
    const sim = createSimulation({ seed, coupling: 4, bridgeCount: 72 });
    for (let i = 0; i < 20; i++) stepSimulation(sim);
    const offlineIds = Array.from({ length: offlineCount }, (_, i) => i);
    setNodeAvailability(sim, offlineIds, false);
    for (let i = 0; i < 300; i++) stepSimulation(sim);
    const postRejoin = setNodeAvailability(sim, offlineIds, true);
    let recoverySteps = null;
    for (let i = 1; i <= 1800; i++) {
      const metrics = stepSimulation(sim);
      if (metrics.coherence >= 0.98 && metrics.maxPhaseError <= 0.25) {
        recoverySteps = i;
        break;
      }
    }
    const final = circularMetrics(sim.phases, sim.active);
    recoveryRows.push({
      seed, offlineCount,
      postRejoinCoherence: postRejoin.coherence,
      postRejoinMaxPhaseError: postRejoin.maxPhaseError,
      recoverySteps,
      finalCoherence: final.coherence,
      finalMaxPhaseError: final.maxPhaseError
    });
  }
}

const report = {
  model: '144-role classical coupled-phase simulation',
  environment: { platform: process.platform, node: process.version },
  thresholds: { coherence: 0.98, maximumPhaseErrorRadians: 0.25 },
  sensitivity: {
    seeds, configurations, frequencySpreads, maxSteps,
    totalRuns: rows.length,
    converged: rows.filter(row => row.converged).length,
    failedWithinHorizon: rows.filter(row => !row.converged).length,
    groups, rows
  },
  recovery: {
    seeds: recoverySeeds, offlineCounts, maxRecoverySteps: 1800,
    totalRuns: recoveryRows.length,
    recovered: recoveryRows.filter(row => row.recoverySteps !== null).length,
    rows: recoveryRows
  },
  limitations: [
    'Only the listed seeds and configurations were tested.',
    'Failure means thresholds were not reached within the configured horizon.',
    'Message counts are simulated neighbor reads, not measured network traffic.',
    'This is a classical simulation; no live agents or physical oscillators are measured.'
  ]
};

require('node:fs').writeFileSync(
  'phase-lock-expanded-results.json',
  JSON.stringify(report, null, 2)
);
console.log(JSON.stringify({
  sensitivity: {
    totalRuns: report.sensitivity.totalRuns,
    converged: report.sensitivity.converged,
    failedWithinHorizon: report.sensitivity.failedWithinHorizon,
    groups: report.sensitivity.groups
  },
  recovery: {
    totalRuns: report.recovery.totalRuns,
    recovered: report.recovery.recovered,
    minRecoverySteps: Math.min(...recoveryRows.map(row => row.recoverySteps ?? Infinity)),
    maxRecoverySteps: Math.max(...recoveryRows.map(row => row.recoverySteps ?? 0))
  }
}, null, 2));
