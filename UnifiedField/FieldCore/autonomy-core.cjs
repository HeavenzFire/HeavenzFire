'use strict';

const { DECISIONS, evaluatePolicy } = require('./ternary-policy-engine.cjs');

const RISK = Object.freeze({ READ_ONLY: 'read_only', COMPUTE: 'compute', REVERSIBLE_WRITE: 'reversible_write', EXTERNAL_EFFECT: 'external_effect', IRREVERSIBLE: 'irreversible' });
const AUTO_CLASSES = new Set([RISK.READ_ONLY, RISK.COMPUTE]);
const VALID_RISKS = new Set(Object.values(RISK));

function deny(action, reason) { return Object.freeze({ decision: -1, label: 'deny', action: action || null, reasons: Object.freeze([reason]) }); }
function abstain(action, reason) { return Object.freeze({ decision: 0, label: 'abstain', action: action || null, reasons: Object.freeze([reason]) }); }

// Pure admission decision: no clock, I/O, provider calls, or execution side effects.
function evaluateAutonomyAdmission(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return deny(null, 'invalid_input');
  const { action, taskId, riskClass, policy, evidence, approval, safety, budget, estimated } = input;
  if (typeof action !== 'string' || !action.trim()) return deny(null, 'invalid_action');
  if (typeof taskId !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(taskId)) return deny(action, 'invalid_task_id');
  if (!VALID_RISKS.has(riskClass)) return deny(action, 'invalid_risk_class');
  if (riskClass === RISK.IRREVERSIBLE) return deny(action, 'irreversible_action_forbidden');
  if (!safety || safety.enabled !== true) return abstain(action, 'safety_not_enabled');
  if (safety.killSwitch === true) return deny(action, 'kill_switch_engaged');
  if (safety.killSwitch !== false) return abstain(action, 'kill_switch_state_unknown');
  if (safety.isolationVerified !== true) return abstain(action, 'execution_isolation_unverified');
  if (!budget || !estimated || !Number.isFinite(budget.remainingEnergyWh) || !Number.isFinite(budget.remainingRuntimeMs) || !Number.isFinite(estimated.energyWh) || !Number.isFinite(estimated.runtimeMs) || budget.remainingEnergyWh < 0 || budget.remainingRuntimeMs < 0 || estimated.energyWh < 0 || estimated.runtimeMs < 0) return abstain(action, 'resource_budget_missing_or_invalid');
  if (estimated.energyWh > budget.remainingEnergyWh || estimated.runtimeMs > budget.remainingRuntimeMs) return deny(action, 'resource_budget_exceeded');
  if (!policy || !Array.isArray(policy.allowActions) || !Array.isArray(policy.denyActions) || !policy.allowActions.includes(action)) return deny(action, 'action_not_allowlisted');
  if (!policy.riskByAction || typeof policy.riskByAction !== 'object' || Array.isArray(policy.riskByAction) || typeof policy.riskByAction[action] !== 'string') return deny(action, 'action_risk_classification_missing');
  if (policy.riskByAction[action] !== riskClass) return deny(action, 'action_risk_classification_mismatch');
  const approvalRequired = !AUTO_CLASSES.has(riskClass);
  const decision = evaluatePolicy({ action, taskId, policy: { allowActions: policy.allowActions, denyActions: policy.denyActions, requireApproval: approvalRequired }, evidence, approval: approval || { status: 'not_required' }, taskId });
  return Object.freeze({ ...decision, riskClass, approvalRequired, autonomousDispatch: decision.decision === DECISIONS.ALLOW, resourceEstimate: Object.freeze({ energyWh: estimated.energyWh, runtimeMs: estimated.runtimeMs }) });
}

// Choose minimum estimated energy, then latency, then stable ID. This does not dispatch.
function selectEnergyEfficientBackend({ backends, requiredCapabilities = [], maxEnergyWh = Infinity, maxLatencyMs = Infinity } = {}) {
  if (!Array.isArray(backends) || !Array.isArray(requiredCapabilities) || (!Number.isFinite(maxEnergyWh) && maxEnergyWh !== Infinity) || (!Number.isFinite(maxLatencyMs) && maxLatencyMs !== Infinity)) return Object.freeze({ selected: null, reason: 'invalid_planner_input', candidates: Object.freeze([]) });
  const eligible = backends.filter(item => item && typeof item.id === 'string' && item.id.trim() && item.healthy === true && item.capacityAvailable === true && Number.isFinite(item.energyPerTaskWh) && item.energyPerTaskWh >= 0 && Number.isFinite(item.latencyMs) && item.latencyMs >= 0 && Array.isArray(item.capabilities) && requiredCapabilities.every(capability => item.capabilities.includes(capability)) && item.energyPerTaskWh <= maxEnergyWh && item.latencyMs <= maxLatencyMs).slice().sort((a, b) => a.energyPerTaskWh - b.energyPerTaskWh || a.latencyMs - b.latencyMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (!eligible.length) return Object.freeze({ selected: null, reason: 'no_backend_meets_constraints', candidates: Object.freeze([]) });
  const best = eligible[0];
  return Object.freeze({ selected: Object.freeze({ id: best.id, energyPerTaskWh: best.energyPerTaskWh, latencyMs: best.latencyMs }), reason: 'minimum_estimated_energy_then_latency_then_id', candidates: Object.freeze(eligible.map(item => item.id)) });
}

module.exports = { RISK, evaluateAutonomyAdmission, selectEnergyEfficientBackend };
