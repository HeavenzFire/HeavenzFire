'use strict';

// Canonical, immutable role catalogue and dependency DAG for every orchestrator.
// Consumers must import this module; do not maintain local role-list copies.

const ROLES = Object.freeze([
  Object.freeze({ id: 'architect', title: 'Architect', dependsOn: Object.freeze([]), task: 'Define boundaries, interfaces, and the smallest viable design.' }),
  Object.freeze({ id: 'planner', title: 'Planner', dependsOn: Object.freeze(['architect']), task: 'Produce an ordered implementation plan with concrete checkpoints.' }),
  Object.freeze({ id: 'researcher', title: 'Researcher', dependsOn: Object.freeze(['architect']), task: 'Separate repository evidence from assumptions and list unknowns.' }),
  Object.freeze({ id: 'requirements', title: 'Requirements', dependsOn: Object.freeze(['architect']), task: 'Convert the goal into testable acceptance criteria.' }),
  Object.freeze({ id: 'designer', title: 'Designer', dependsOn: Object.freeze(['requirements']), task: 'Define component interfaces and failure-state behavior.' }),
  Object.freeze({ id: 'builder', title: 'Builder', dependsOn: Object.freeze(['planner', 'designer']), task: 'Propose minimal code changes; do not claim to have edited files.' }),
  Object.freeze({ id: 'integrator', title: 'Integrator', dependsOn: Object.freeze(['builder']), task: 'Check integration boundaries, contracts, and compatibility.' }),
  Object.freeze({ id: 'test-engineer', title: 'Test Engineer', dependsOn: Object.freeze(['builder']), task: 'Specify executable regression tests and expected results.' }),
  Object.freeze({ id: 'security-reviewer', title: 'Security Reviewer', dependsOn: Object.freeze(['designer']), task: 'Identify concrete trust boundaries, threats, and mitigations.' }),
  Object.freeze({ id: 'adversarial-verifier', title: 'Adversarial Verifier', dependsOn: Object.freeze(['builder', 'security-reviewer']), task: 'Challenge claims and propose negative tests.' }),
  Object.freeze({ id: 'reliability-engineer', title: 'Reliability Engineer', dependsOn: Object.freeze(['designer', 'builder']), task: 'Analyze timeouts, retries, crashes, recovery, and idempotency.' }),
  Object.freeze({ id: 'performance-analyst', title: 'Performance Analyst', dependsOn: Object.freeze(['test-engineer']), task: 'Identify measurable bottlenecks and a reproducible benchmark.' }),
  Object.freeze({ id: 'documentation', title: 'Documentation', dependsOn: Object.freeze(['builder']), task: 'Draft operator instructions and clearly state limitations.' }),
  Object.freeze({ id: 'evidence-auditor', title: 'Evidence Auditor', dependsOn: Object.freeze(['test-engineer', 'adversarial-verifier']), task: 'Classify each claim as verified, unverified, or contradicted.' }),
  Object.freeze({ id: 'release-manager', title: 'Release Manager', dependsOn: Object.freeze(['integrator', 'evidence-auditor', 'documentation']), task: 'Define release gates and rollback; never assume CI passed.' }),
  Object.freeze({ id: 'synthesis', title: 'Synthesis', dependsOn: Object.freeze(['researcher', 'requirements', 'integrator', 'test-engineer', 'security-reviewer', 'adversarial-verifier', 'reliability-engineer', 'performance-analyst', 'documentation', 'evidence-auditor', 'release-manager']), task: 'Summarize cross-role findings, unresolved risks, and next steps.' })
]);

function validateRoleRegistry(roles = ROLES) {
  if (!Array.isArray(roles) || roles.length !== 16) throw new TypeError('role_registry_must_contain_16_roles');
  const byId = new Map();
  for (const role of roles) {
    if (!role || typeof role !== 'object' || typeof role.id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(role.id)) {
      throw new TypeError('role_id_invalid');
    }
    if (byId.has(role.id)) throw new Error('role_id_duplicate:' + role.id);
    if (typeof role.title !== 'string' || !role.title.trim() || typeof role.task !== 'string' || !role.task.trim()) {
      throw new TypeError('role_metadata_invalid:' + role.id);
    }
    if (!Array.isArray(role.dependsOn) || new Set(role.dependsOn).size !== role.dependsOn.length) {
      throw new TypeError('role_dependencies_invalid:' + role.id);
    }
    byId.set(role.id, role);
  }
  for (const role of roles) {
    for (const dependency of role.dependsOn) {
      if (!byId.has(dependency)) throw new Error('role_dependency_missing:' + role.id + ':' + dependency);
      if (dependency === role.id) throw new Error('role_self_dependency:' + role.id);
    }
  }
  const visiting = new Set();
  const visited = new Set();
  function visit(id) {
    if (visiting.has(id)) throw new Error('role_dependency_cycle:' + id);
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of byId.get(id).dependsOn) visit(dependency);
    visiting.delete(id);
    visited.add(id);
  }
  for (const role of roles) visit(role.id);
  return true;
}

validateRoleRegistry();
module.exports = Object.freeze({ ROLES, validateRoleRegistry });
