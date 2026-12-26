'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAzazelStudioAvatarAdapter } = require('./azazel-studio-avatar-adapter.cjs');
const rig = require('../AvatarKernel/avatar-rig.cjs');

test('exposes the canonical UHAK rig and a complete neutral pose to Studio', () => {
  const adapter = createAzazelStudioAvatarAdapter();
  const snapshot = adapter.getSnapshot();
  assert.equal(snapshot.schema, 'heavenzfire.azazel-studio-avatar-snapshot.v1');
  assert.equal(snapshot.rig.rigId, rig.RIG_ID);
  assert.equal(snapshot.rig.jointCount, rig.JOINTS.length);
  assert.equal(snapshot.pose.joints.length, rig.JOINTS.length);
});

test('accepts a validated articulated pose and increments revision', () => {
  const adapter = createAzazelStudioAvatarAdapter();
  const pose = rig.createPose([{ jointId: 'upper_arm_r', rotation: [0, 0, -35] }]);
  const snapshot = adapter.setPose(pose);
  assert.equal(snapshot.poseRevision, 1);
  assert.deepEqual(snapshot.pose.joints.find(x => x.jointId === 'upper_arm_r').rotation, [0, 0, -35]);
});

test('rejects invalid pose without changing the last accepted pose', () => {
  const adapter = createAzazelStudioAvatarAdapter();
  const initial = adapter.getSnapshot();
  const invalid = { ...initial.pose, joints: initial.pose.joints.slice(1) };
  assert.throws(() => adapter.setPose(invalid), /pose_incomplete/);
  assert.equal(adapter.getSnapshot().poseRevision, 0);
  assert.deepEqual(adapter.getSnapshot().pose, initial.pose);
});

test('resets pose deterministically', () => {
  const adapter = createAzazelStudioAvatarAdapter();
  adapter.setPose(rig.createPose([{ jointId: 'head', rotation: [0, 15, 0] }]));
  const reset = adapter.resetPose();
  assert.equal(reset.poseRevision, 2);
  assert.ok(reset.pose.joints.every(x => x.rotation.every(v => v === 0)));
});

test('reads AvatarBody state without issuing movement or hardware commands', () => {
  let reads = 0;
  let writes = 0;
  const bodyState = { mode: 'simulated', motion: { sequence: 0 } };
  const adapter = createAzazelStudioAvatarAdapter({
    getBodyState: () => { reads += 1; return bodyState; },
    move: () => { writes += 1; },
    setHardwareStatus: () => { writes += 1; }
  });
  assert.deepEqual(adapter.getSnapshot().body, bodyState);
  assert.equal(reads, 1);
  assert.equal(writes, 0);
  assert.equal(adapter.getSnapshot().capabilities.physicalActuationEnabled, false);
});

test('does not claim a renderer or skinned mesh exists', () => {
  const snapshot = createAzazelStudioAvatarAdapter().getSnapshot();
  assert.equal(snapshot.capabilities.rendererAttached, false);
  assert.equal(snapshot.capabilities.skinnedMeshAttached, false);
});
