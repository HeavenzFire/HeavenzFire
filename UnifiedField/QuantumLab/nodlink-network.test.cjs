'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  digitalRoot9, rodinDoublingCycle, quadruplingCircuit, toroidalWinding,
  createRoleTopology, NodlinkNetwork
} = require('./nodlink-network.cjs');

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-nodlink-'));
  const statePath = path.join(dir, 'network.json');
  const roles = [
    { id: 'architect', dependsOn: [] },
    { id: 'planner', dependsOn: ['architect'] },
    { id: 'builder', dependsOn: ['planner'] }
  ];
  const initial = createRoleTopology(roles);
  const network = new NodlinkNetwork({ statePath, initial });
  return { dir, statePath, roles, network, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('Rodin-inspired doubling cycle is the deterministic modulo-9 loop', () => {
  assert.equal(digitalRoot9(16), 7);
  assert.deepEqual(rodinDoublingCycle(1, 6), [1, 2, 4, 8, 7, 5, 1]);
});

test('quadrupling circuit composes two doublings and exposes four branch outputs', () => {
  const result = quadruplingCircuit(1);
  assert.equal(result.quadrupledValue, 4);
  assert.deepEqual(result.stages.map(stage => stage.value), [2, 4]);
  assert.deepEqual(result.fourLaneOutputs.map(branch => branch.value), [1, 2, 4, 8]);
  assert.match(result.limitations.join(' '), /not an electrical power multiplier/);
});

test('12-by-5 toroidal index winding visits all positions and closes', () => {
  const result = toroidalWinding();
  assert.equal(result.uniquePositionCount, 12);
  assert.deepEqual(result.closedPath.slice(0, -1), result.positions);
  assert.equal(result.closedPath[0], result.closedPath.at(-1));
  assert.deepEqual(result.positions, [0, 5, 10, 3, 8, 1, 6, 11, 4, 9, 2, 7]);
  assert.throws(() => toroidalWinding({ crossSection: 12, toroidalTurns: 6 }), /coprime/);
});

test('each nodlink endpoint controls ingress and egress independently', t => {
  const f = fixture(); t.after(f.cleanup);
  const plan = f.network.planRoleDag(f.roles);
  assert.equal(plan.ok, true);
  const link = f.network.snapshot().links.find(item => item.id === plan.routes[0].linkId);
  assert.equal(f.network.route('architect', 'planner').mode, 'BRAIDED_OPEN_PATH');
  f.network.setValve(link.id, 'a', 'egress', false);
  assert.equal(f.network.route('architect', 'planner').mode, 'BRAIDED_OPEN_PATH'); // alternate braid strand
  const all = f.network.snapshot().links.filter(item => item.from === 'architect' && item.to === 'planner');
  for (const item of all) {
    f.network.setValve(item.id, 'a', 'egress', false);
    f.network.setValve(item.id, 'b', 'ingress', false);
  }
  assert.equal(f.network.route('architect', 'planner').mode, 'BLOCKED');
  // Reverse flow has separate valves at the opposite ends.
  assert.equal(f.network.route('planner', 'architect').mode, 'BRAIDED_OPEN_PATH');
  for (const item of all) {
    f.network.setValve(item.id, 'b', 'egress', false);
    f.network.setValve(item.id, 'a', 'ingress', false);
  }
  assert.equal(f.network.route('planner', 'architect').mode, 'BLOCKED');
});

test('role DAG selects an available strand and blocks only when every strand is shut', t => {
  const f = fixture(); t.after(f.cleanup);
  const before = f.network.planRoleDag(f.roles);
  assert.equal(before.ok, true);
  const selected = before.routes[0];
  f.network.setValve(selected.linkId, 'a', 'egress', false);
  const rerouted = f.network.planRoleDag(f.roles);
  assert.equal(rerouted.ok, true);
  assert.notEqual(rerouted.routes[0].linkId, selected.linkId);
  const links = f.network.snapshot().links.filter(item => item.from === 'architect' && item.to === 'planner');
  for (const link of links) {
    f.network.setValve(link.id, 'a', 'egress', false);
    f.network.setValve(link.id, 'b', 'ingress', false);
  }
  const blocked = f.network.planRoleDag(f.roles);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.blocked.length, 1);
});

test('lock metadata write failure closes the descriptor and removes only the owned lock', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-nodlink-lock-failure-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, 'network.json');
  const lockPath = statePath + '.lock';
  const originalWriteFileSync = fs.writeFileSync;
  fs.writeFileSync = function (target, ...args) {
    if (typeof target === 'number') {
      const error = new Error('synthetic disk full');
      error.code = 'ENOSPC';
      throw error;
    }
    return originalWriteFileSync.call(this, target, ...args);
  };
  try {
    assert.throws(() => new NodlinkNetwork({ statePath }), /synthetic disk full/);
  } finally {
    fs.writeFileSync = originalWriteFileSync;
  }
  assert.equal(fs.existsSync(lockPath), false);
  assert.doesNotThrow(() => new NodlinkNetwork({ statePath }));
});
test('network state survives reconstruction and retains valve positions', t => {
  const f = fixture(); t.after(f.cleanup);
  const link = f.network.snapshot().links[0];
  f.network.setValve(link.id, 'b', 'ingress', false);
  const reopened = new NodlinkNetwork({ statePath: f.statePath, initial: { nodes: [], links: [] } });
  assert.equal(reopened.snapshot().links.find(item => item.id === link.id).valves.b.ingress, false);
});

test('rejects invalid endpoint and valve commands', t => {
  const f = fixture(); t.after(f.cleanup);
  const id = f.network.snapshot().links[0].id;
  assert.throws(() => f.network.setValve(id, 'c', 'ingress', false), /end a\|b/);
  assert.throws(() => f.network.setValve(id, 'a', 'body', false), /valve ingress/);
  assert.throws(() => f.network.setValve(id, 'a', 'egress', 'closed'), /boolean open/);
});
