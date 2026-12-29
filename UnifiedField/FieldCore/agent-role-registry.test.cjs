'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ROLES, validateRoleRegistry } = require('./agent-role-registry.cjs');

test('canonical role registry is immutable, unique, complete, and acyclic', () => {
  assert.equal(ROLES.length, 16);
  assert.equal(validateRoleRegistry(), true);
  assert.equal(new Set(ROLES.map(role => role.id)).size, 16);
  assert.ok(Object.isFrozen(ROLES));
  for (const role of ROLES) {
    assert.ok(Object.isFrozen(role));
    assert.ok(Object.isFrozen(role.dependsOn));
  }
});

test('rejects duplicate IDs, missing dependencies, and cycles', () => {
  assert.throws(() => validateRoleRegistry(ROLES.map((role, index) => index === 1 ? { ...role, id: ROLES[0].id } : role)), /role_id_duplicate/);
  assert.throws(() => validateRoleRegistry(ROLES.map((role, index) => index === 0 ? { ...role, dependsOn: ['missing-role'] } : role)), /role_dependency_missing/);
  assert.throws(() => validateRoleRegistry(ROLES.map((role, index) => index === 0 ? { ...role, dependsOn: ['planner'] } : index === 1 ? { ...role, dependsOn: ['architect'] } : role)), /role_dependency_cycle/);
});
