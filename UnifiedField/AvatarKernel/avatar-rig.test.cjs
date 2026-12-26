'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const rig = require('./avatar-rig.cjs');

test('defines a complete full-body rig with stable unique joint IDs', () => {
  assert.ok(rig.JOINTS.length >= 70);
  assert.equal(new Set(rig.JOINTS.map(item => item.id)).size, rig.JOINTS.length);
  assert.equal(rig.validateRig().valid, true);
});

test('every non-root joint has an existing parent and the hierarchy is acyclic', () => {
  const ids = new Set(rig.JOINTS.map(item => item.id));
  for (const item of rig.JOINTS) {
    if (item.id !== 'root') assert.ok(ids.has(item.parent), `${item.id} parent missing`);
  }
  assert.equal(rig.validateRig().root, 'root');
});

test('contains bilateral arm, hand, finger, leg and foot chains', () => {
  for (const side of ['l', 'r']) {
    for (const id of [
      `clavicle_${side}`, `upper_arm_${side}`, `forearm_${side}`, `wrist_${side}`, `hand_${side}`,
      `thumb_metacarpal_${side}`, `thumb_proximal_${side}`, `thumb_distal_${side}`,
      `index_metacarpal_${side}`, `index_proximal_${side}`, `index_intermediate_${side}`, `index_distal_${side}`,
      `middle_metacarpal_${side}`, `middle_proximal_${side}`, `middle_intermediate_${side}`, `middle_distal_${side}`,
      `ring_metacarpal_${side}`, `ring_proximal_${side}`, `ring_intermediate_${side}`, `ring_distal_${side}`,
      `little_metacarpal_${side}`, `little_proximal_${side}`, `little_intermediate_${side}`, `little_distal_${side}`,
      `thigh_${side}`, `calf_${side}`, `ankle_${side}`, `foot_${side}`, `ball_${side}`, `toe_${side}`
    ]) assert.ok(rig.JOINTS.some(item => item.id === id), `missing ${id}`);
  }
});

test('neutral pose covers every joint and uses identity transforms', () => {
  const pose = rig.createNeutralPose();
  assert.equal(pose.joints.length, rig.JOINTS.length);
  assert.deepEqual(pose.joints[0], {
    jointId: 'root', rotation: [0, 0, 0], translation: [0, 0, 0], scale: [1, 1, 1]
  });
  assert.equal(rig.validatePose(pose).joints.length, rig.JOINTS.length);
});

test('createPose changes requested joints while preserving all others', () => {
  const pose = rig.createPose([{ jointId: 'upper_arm_l', rotation: [0, 0, 35] }]);
  const changed = pose.joints.find(item => item.jointId === 'upper_arm_l');
  const unchanged = pose.joints.find(item => item.jointId === 'upper_arm_r');
  assert.deepEqual(changed.rotation, [0, 0, 35]);
  assert.deepEqual(unchanged.rotation, [0, 0, 0]);
  assert.equal(pose.joints.length, rig.JOINTS.length);
});

test('mirrors left and right joint identifiers without changing central IDs', () => {
  assert.equal(rig.mirrorJointId('upper_arm_l'), 'upper_arm_r');
  assert.equal(rig.mirrorJointId('toe_r'), 'toe_l');
  assert.equal(rig.mirrorJointId('head'), 'head');
  assert.throws(() => rig.mirrorJointId('unknown_l'), /joint_unknown/);
});

test('rejects unknown joints and duplicate targets', () => {
  assert.throws(() => rig.createPose([{ jointId: 'wing_l', rotation: [0, 0, 0] }]), /pose_joint_unknown/);
  assert.throws(() => rig.createPose([
    { jointId: 'head', rotation: [0, 0, 0] },
    { jointId: 'head', rotation: [0, 0, 0] }
  ]), /pose_joint_duplicate/);
});

test('rejects non-finite rotations and malformed vectors', () => {
  assert.throws(() => rig.createPose([{ jointId: 'head', rotation: [0, Number.NaN, 0] }]), /finite_numbers/);
  assert.throws(() => rig.createPose([{ jointId: 'head', rotation: [0, 0] }]), /finite_numbers/);
});

test('rejects rotations outside declared per-joint limits', () => {
  assert.throws(() => rig.createPose([{ jointId: 'calf_l', rotation: [180, 0, 0] }]), /pose_rotation_out_of_range/);
});

test('rejects incomplete poses unless partial validation is explicitly requested', () => {
  const partial = {
    schema: rig.POSE_SCHEMA,
    rigId: rig.RIG_ID,
    rigVersion: 1,
    joints: [{ jointId: 'head', rotation: [0, 0, 0], translation: [0, 0, 0], scale: [1, 1, 1] }]
  };
  assert.throws(() => rig.validatePose(partial), /pose_incomplete/);
  assert.equal(rig.validatePose(partial, { allowPartial: true }).joints.length, 1);
});

test('rejects zero, negative and excessive scale values', () => {
  assert.throws(() => rig.createPose([{ jointId: 'head', scale: [1, 0, 1] }]), /pose_scale_out_of_range/);
  assert.throws(() => rig.createPose([{ jointId: 'head', scale: [101, 1, 1] }]), /pose_scale_out_of_range/);
});

test('manifest declares versioned coordinate system, units and joint count', () => {
  const manifest = rig.createRigManifest();
  assert.equal(manifest.schema, 'heavenzfire.universal-avatar-rig.v1');
  assert.equal(manifest.coordinateSystem, 'right-handed-y-up-meters');
  assert.equal(manifest.units, 'meters');
  assert.equal(manifest.jointCount, rig.JOINTS.length);
});
