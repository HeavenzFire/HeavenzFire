'use strict';

const DEFAULTS = Object.freeze({
  workers: 1000,
  tasksPerWorker: 1000,
  clockTransitionsPerTask: 1000,
  gateCapacitanceF: 1e-15,
  supplyVoltageV: 1,
  resonatorQ: 10
});

/**
 * Educational first-order scenario model.
 *
 * Baseline uses C*V^2 per complete charge/discharge event. The resonant
 * loss fraction pi/(2Q) is an explicit scenario assumption, NOT a universal
 * circuit law or measured property of a physical clock tree. Real resonant
 * clock distribution requires topology, parasitics, driver, load and measured
 * Q/efficiency data.
 */
function validateConfig(config = {}) {
  const value = { ...DEFAULTS, ...config };
  for (const key of ['workers', 'tasksPerWorker', 'clockTransitionsPerTask']) {
    if (!Number.isSafeInteger(value[key]) || value[key] < 0) {
      throw new RangeError(key + '_must_be_a_nonnegative_safe_integer');
    }
  }
  if (!(value.gateCapacitanceF > 0) || !Number.isFinite(value.gateCapacitanceF)) {
    throw new RangeError('gateCapacitanceF_must_be_positive_and_finite');
  }
  if (!(value.supplyVoltageV > 0) || !Number.isFinite(value.supplyVoltageV)) {
    throw new RangeError('supplyVoltageV_must_be_positive_and_finite');
  }
  if (!(value.resonatorQ > Math.PI / 2) || !Number.isFinite(value.resonatorQ)) {
    throw new RangeError('resonatorQ_must_be_finite_and_greater_than_pi_over_2');
  }
  const events = value.workers * value.tasksPerWorker * value.clockTransitionsPerTask;
  if (!Number.isSafeInteger(events)) throw new RangeError('total_clock_transitions_exceed_safe_integer');
  return { ...value, totalClockTransitions: events };
}

function simulateResonantClocking(config = {}) {
  const c = validateConfig(config);
  const energyPerTransitionJ = c.gateCapacitanceF * c.supplyVoltageV ** 2;
  const baselineClockEnergyJ = c.totalClockTransitions * energyPerTransitionJ;

  // Deliberately exposed as an assumption so callers cannot mistake it for
  // a hardware-derived efficiency.
  const assumedResonantLossFraction = Math.PI / (2 * c.resonatorQ);
  const assumedRecoveredFraction = 1 - assumedResonantLossFraction;
  const resonantClockLossJ = baselineClockEnergyJ * assumedResonantLossFraction;
  const modeledSavingsJ = baselineClockEnergyJ - resonantClockLossJ;

  return {
    schema: 'heavenzfire.htas.resonant-clocking-scenario.v1',
    executionClass: 'ANALYTICAL_SCENARIO_NOT_HARDWARE_MEASUREMENT',
    workload: {
      workers: c.workers,
      tasksPerWorker: c.tasksPerWorker,
      clockTransitionsPerTask: c.clockTransitionsPerTask,
      totalClockTransitions: c.totalClockTransitions,
      eventKind: 'assumed_clock_transitions_not_measured_instruction_or_bit_flips'
    },
    assumptions: {
      gateCapacitanceF: c.gateCapacitanceF,
      supplyVoltageV: c.supplyVoltageV,
      resonatorQ: c.resonatorQ,
      baselineEnergyConvention: 'C_times_V_squared_per_complete_charge_discharge_event',
      resonantLossModel: 'pi_divided_by_2Q',
      resonantLossFraction: assumedResonantLossFraction,
      recoveredFraction: assumedRecoveredFraction,
      qModelIsMeasured: false
    },
    energy: {
      baselineClockEnergyJ,
      modeledResonantLossJ: resonantClockLossJ,
      modeledSavingsJ,
      modeledSavingsPercent: assumedRecoveredFraction * 100,
      measuredWholeSystemEnergyJ: null,
      measuredClockTreeEnergyJ: null,
      measurementStatus: 'NOT_MEASURED'
    },
    limitations: [
      'The pi/(2Q) loss expression is a selectable first-order scenario assumption, not a universal resonant-clock efficiency law.',
      'A 1 fF load is a toy gate-load proxy, not the capacitance of a complete clock distribution network.',
      'Clock transitions are modeled inputs; they are not inferred from agent count, task count, instructions, or bit flips.',
      'No physical clock circuit is driven or modified by this software.',
      'RAPL package energy cannot isolate clock-tree energy; hardware A/B needs a fixed host, workload, thermal state and repeated trials.',
      'The model excludes clock drivers, wiring, parasitics, skew control, PLLs, leakage, compute, memory, I/O and cooling.'
    ]
  };
}

if (require.main === module) {
  try {
    const config = {};
    for (let i = 2; i < process.argv.length; i += 1) {
      const match = /^(--[a-z-]+)=(.+)$/.exec(process.argv[i]);
      if (!match) throw new Error('arguments_must_use_--name=value');
      const key = match[1].slice(2).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) throw new Error('unknown_argument:' + match[1]);
      config[key] = Number(match[2]);
    }
    process.stdout.write(JSON.stringify(simulateResonantClocking(config), null, 2) + '\n');
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    process.exitCode = 2;
  }
}

module.exports = { DEFAULTS, validateConfig, simulateResonantClocking };
