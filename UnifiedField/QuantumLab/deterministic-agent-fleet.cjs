'use strict';

// Plans stable role-to-backend assignments. It does not start workers or dispatch tasks.
const { ROLES } = require('./sixteen-role-orchestrator.cjs');

const PLAN_STATE = 'PLANNED_NOT_DISPATCHED';
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function validateRoles(roles) {
  if (!Array.isArray(roles) || roles.length < 1 || roles.length > 144) {
    throw new TypeError('roles must contain 1..144 role definitions');
  }

  const ids = new Set();
  for (const role of roles) {
    if (!role || typeof role.id !== 'string' || !ID_PATTERN.test(role.id)) {
      throw new TypeError('every role must have a valid id');
    }
    if (role.title !== undefined &&
        (typeof role.title !== 'string' || !role.title.trim() || role.title.length > 128)) {
      throw new TypeError('role title must be non-empty text up to 128 characters');
    }
    if (ids.has(role.id)) throw new TypeError('duplicate role id: ' + role.id);
    ids.add(role.id);
    if (!Array.isArray(role.dependsOn) || role.dependsOn.some(id => typeof id !== 'string')) {
      throw new TypeError('role dependencies must be an array of role IDs');
    }
  }

  const completed = new Set();
  for (const role of roles) {
    for (const dependency of role.dependsOn) {
      if (!ids.has(dependency)) {
        throw new TypeError('unknown dependency ' + dependency + ' for ' + role.id);
      }
      if (!completed.has(dependency)) {
        throw new TypeError('roles must be supplied in dependency order: ' + role.id);
      }
    }
    completed.add(role.id);
  }
  return roles;
}

function normalizeBackends(backends, allowRemote) {
  if (!Array.isArray(backends)) throw new TypeError('backends must be an array');
  const ids = new Set();

  return backends.filter(backend => {
    if (!backend || typeof backend.id !== 'string' || !ID_PATTERN.test(backend.id)) {
      throw new TypeError('backend has an invalid id');
    }
    if (ids.has(backend.id)) throw new TypeError('duplicate backend id: ' + backend.id);
    ids.add(backend.id);
    return backend.state === 'healthy' &&
      Array.isArray(backend.capabilities) && backend.capabilities.includes('chat') &&
      (backend.kind === 'local' || (allowRemote && backend.kind === 'remote'));
  }).map(backend => {
    if (!Number.isInteger(backend.maxParallel) || backend.maxParallel < 1 || backend.maxParallel > 64) {
      throw new TypeError('backend maxParallel must be 1..64: ' + backend.id);
    }
    if (typeof backend.model !== 'string' || !backend.model.trim()) {
      throw new TypeError('backend model must be non-empty: ' + backend.id);
    }
    const priority = backend.priority === undefined ? 100 : backend.priority;
    if (!Number.isInteger(priority) || priority < 0 || priority > 10000) {
      throw new TypeError('backend priority must be 0..10000: ' + backend.id);
    }
    return {
      id: backend.id,
      kind: backend.kind,
      model: backend.model,
      maxParallel: backend.maxParallel,
      priority
    };
  }).sort((a, b) => a.priority - b.priority || compareText(a.id, b.id));
}

function compareLoad(a, b, loads) {
  const left = loads.get(a.id) * b.maxParallel;
  const right = loads.get(b.id) * a.maxParallel;
  if (left !== right) return left - right;
  if (a.kind !== b.kind) return a.kind === 'local' ? -1 : 1;
  return a.priority - b.priority || compareText(a.id, b.id);
}

function planDeterministicAgentFleet({
  roles = ROLES,
  backends,
  requestedParallelism = 2,
  maxParallel = 16,
  allowRemote = false
} = {}) {
  validateRoles(roles);
  if (!Number.isInteger(requestedParallelism) || requestedParallelism < 1 || requestedParallelism > 16) {
    throw new TypeError('requestedParallelism must be 1..16');
  }
  if (!Number.isInteger(maxParallel) || maxParallel < 1 || maxParallel > 16) {
    throw new TypeError('maxParallel must be 1..16');
  }
  if (typeof allowRemote !== 'boolean') throw new TypeError('allowRemote must be boolean');

  const eligible = normalizeBackends(backends, allowRemote);
  const backendSlots = eligible.reduce((sum, backend) => sum + backend.maxParallel, 0);
  const effectiveParallelism = Math.min(
    requestedParallelism, maxParallel, roles.length, backendSlots
  );
  const loads = new Map(eligible.map(backend => [backend.id, 0]));

  const assignments = roles.map(role => {
    if (!eligible.length) {
      return {
        roleId: role.id,
        title: role.title || role.id,
        dependsOn: [...role.dependsOn],
        state: 'UNASSIGNED_NO_HEALTHY_BACKEND',
        backendId: null,
        model: null
      };
    }
    const backend = [...eligible].sort((a, b) => compareLoad(a, b, loads))[0];
    loads.set(backend.id, loads.get(backend.id) + 1);
    return {
      roleId: role.id,
      title: role.title || role.id,
      dependsOn: [...role.dependsOn],
      state: PLAN_STATE,
      backendId: backend.id,
      model: backend.model
    };
  });

  return {
    schema: 'heavenzfire.deterministic-agent-fleet-plan.v1',
    planState: PLAN_STATE,
    executionStarted: false,
    liveAgentProcesses: 0,
    roleSlotCount: assignments.length,
    assignedRoleSlots: assignments.filter(item => item.backendId).length,
    unassignedRoleSlots: assignments.filter(item => !item.backendId).length,
    requestedParallelism,
    effectiveParallelism,
    backendCapacitySlots: backendSlots,
    remoteBackendsAllowed: allowRemote,
    backends: eligible.map(backend => ({
      id: backend.id,
      kind: backend.kind,
      model: backend.model,
      maxParallel: backend.maxParallel,
      assignedRoleSlots: loads.get(backend.id)
    })),
    assignments
  };
}

module.exports = { PLAN_STATE, validateRoles, planDeterministicAgentFleet };
