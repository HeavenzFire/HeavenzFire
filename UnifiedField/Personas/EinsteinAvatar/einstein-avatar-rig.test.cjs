'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEinsteinAvatarRig, JOINTS, HAND_JOINTS, FACE_CHANNELS, BLENDSHAPES } = require('./einstein-avatar-rig.cjs');

test('full body hierarchy and hand joints are connected', () => {
  const all = { ...JOINTS, ...HAND_JOINTS };
  assert.equal(Object.keys(JOINTS).length, 21);
  assert.equal(Object.keys(HAND_JOINTS).length, 32);
  assert.equal(Object.keys(all).length, 53);
  assert.ok(all.root && all.pelvis && all.spineLower && all.spineUpper && all.chest && all.neck && all.head);
  for (const side of ['L', 'R']) {
    for (const joint of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'toe']) assert.ok(all[`${joint}_${side}`]);
    for (const finger of ['thumb', 'index', 'middle', 'ring', 'little']) {
      const segments = finger === 'thumb' ? ['CMC', 'MCP', 'IP'] : ['MCP', 'PIP', 'DIP'];
      for (const segment of segments) assert.ok(all[`${finger}_${segment}_${side}`]);
    }
  }
  for (const [name, joint] of Object.entries(all)) if (joint.parent) assert.ok(all[joint.parent], name);
});

test('neutral ready pose is balanced and movement capability list is present', () => {
  const state = createEinsteinAvatarRig().getState();
  assert.equal(state.schema, 'heavenzfire.einstein-avatar-rig.v1');
  assert.equal(state.pose.root.length, 3);
  assert.deepEqual(state.centerOfMass, { x: 0, y: 0, z: 0, status: 'neutral_reference_origin_not_physics_simulation' });
  assert.deepEqual(state.movementCapabilities, ['walk', 'turn', 'reach', 'gesture', 'speak', 'express']);
  assert.equal(state.physicalActuationEnabled, false);
});

test('joint rotations enforce per-axis anatomical bounds', () => {
  const rig = createEinsteinAvatarRig();
  assert.doesNotThrow(() => rig.setJointRotation('elbow_L', [90, 0, 0]));
  assert.throws(() => rig.setJointRotation('elbow_L', [170, 0, 0]), /anatomical limit/);
  assert.throws(() => rig.setJointRotation('not_a_joint', [0, 0, 0]), /unknown joint/);
});

test('hands support open, grip and point on both sides', () => {
  const rig = createEinsteinAvatarRig();
  for (const side of ['L', 'R']) for (const gesture of ['open', 'grip', 'point']) {
    const state = rig.setHandGesture(side, gesture);
    assert.equal(state.hands[side], gesture);
  }
  assert.throws(() => rig.setHandGesture('X', 'grip'), /side/);
});

test('face channels and expression blendshapes are bounded', () => {
  const rig = createEinsteinAvatarRig();
  assert.ok(FACE_CHANNELS.jawOpen && FACE_CHANNELS.lipPucker && FACE_CHANNELS.cheekRaise_L);
  assert.ok(FACE_CHANNELS.browInnerUp && FACE_CHANNELS.eyelidBlink_R && FACE_CHANNELS.eyeGazeYaw);
  assert.ok(BLENDSHAPES.includes('speech_aa') && BLENDSHAPES.includes('smile'));
  assert.doesNotThrow(() => rig.setFaceChannel('jawOpen', 0.5));
  assert.doesNotThrow(() => rig.setFaceChannel('eyeGazeYaw', -0.5));
  assert.throws(() => rig.setFaceChannel('jawOpen', 2), /out of range/);
  assert.throws(() => rig.setBlendshape('smile', 2), /between 0 and 1/);
});

test('surface binding is honestly marked pending without an avatar mesh asset', () => {
  const state = createEinsteinAvatarRig().getState();
  assert.equal(state.surfaceBinding.status, 'unbound_no_avatar_mesh_supplied');
  assert.equal(state.surfaceBinding.skinWeightsVerified, false);
  assert.equal(state.surfaceBinding.rendererIntegrationVerified, false);
});
