'use strict';

const SCHEMA = 'heavenzfire.universal-avatar-rig.v1';
const POSE_SCHEMA = 'heavenzfire.universal-avatar-pose.v1';
const RIG_ID = 'heavenzfire.humanoid.fullbody.v1';
const COORDINATE_SYSTEM = 'right-handed-y-up-meters';
const DEFAULT_LIMIT = Object.freeze({ min: Object.freeze([-180, -180, -180]), max: Object.freeze([180, 180, 180]) });

function joint(id, parent, region, side, restPosition, limits = DEFAULT_LIMIT) {
  return Object.freeze({
    id, parent, region, side,
    restPosition: Object.freeze(restPosition),
    rotationMin: limits.min,
    rotationMax: limits.max
  });
}

const ELBOW = Object.freeze({ min: Object.freeze([-10, -10, -10]), max: Object.freeze([150, 10, 10]) });
const KNEE = Object.freeze({ min: Object.freeze([-5, -10, -10]), max: Object.freeze([145, 10, 10]) });
const FINGER = Object.freeze({ min: Object.freeze([-35, -45, -45]), max: Object.freeze([100, 45, 45]) });

const definitions = [
  joint('root', null, 'root', 'center', [0, 0, 0]),
  joint('pelvis', 'root', 'pelvis', 'center', [0, 0.95, 0]),
  joint('spine_01', 'pelvis', 'spine', 'center', [0, 0.12, 0]),
  joint('spine_02', 'spine_01', 'spine', 'center', [0, 0.16, 0]),
  joint('spine_03', 'spine_02', 'thorax', 'center', [0, 0.18, 0]),
  joint('neck', 'spine_03', 'neck', 'center', [0, 0.17, 0]),
  joint('head', 'neck', 'head', 'center', [0, 0.12, 0]),
  joint('jaw', 'head', 'face', 'center', [0, -0.045, 0.035]),
  joint('eye_l', 'head', 'eye', 'left', [-0.032, 0.035, 0.075]),
  joint('eye_r', 'head', 'eye', 'right', [0.032, 0.035, 0.075])
];

for (const side of ['l', 'r']) {
  const sign = side === 'l' ? -1 : 1;
  const label = side === 'l' ? 'left' : 'right';
  definitions.push(
    joint(`clavicle_${side}`, 'spine_03', 'shoulder_girdle', label, [sign * 0.08, 0.10, 0]),
    joint(`upper_arm_${side}`, `clavicle_${side}`, 'upper_limb', label, [sign * 0.12, 0, 0]),
    joint(`forearm_${side}`, `upper_arm_${side}`, 'upper_limb', label, [sign * 0.27, 0, 0], ELBOW),
    joint(`wrist_${side}`, `forearm_${side}`, 'hand', label, [sign * 0.23, 0, 0]),
    joint(`hand_${side}`, `wrist_${side}`, 'hand', label, [sign * 0.065, 0, 0]),
    joint(`thumb_metacarpal_${side}`, `hand_${side}`, 'hand', label, [sign * 0.015, -0.005, 0.025], FINGER),
    joint(`thumb_proximal_${side}`, `thumb_metacarpal_${side}`, 'hand', label, [sign * 0.025, -0.015, 0.025], FINGER),
    joint(`thumb_distal_${side}`, `thumb_proximal_${side}`, 'hand', label, [sign * 0.018, -0.012, 0.022], FINGER)
  );
  for (const [finger, spread] of [['index', -0.022], ['middle', -0.007], ['ring', 0.009], ['little', 0.024]]) {
    const metacarpal = `${finger}_metacarpal_${side}`;
    const proximal = `${finger}_proximal_${side}`;
    const intermediate = `${finger}_intermediate_${side}`;
    const distal = `${finger}_distal_${side}`;
    definitions.push(
      joint(metacarpal, `hand_${side}`, 'hand', label, [sign * 0.012, spread, 0.025], FINGER),
      joint(proximal, metacarpal, 'hand', label, [0, 0, 0.035], FINGER),
      joint(intermediate, proximal, 'hand', label, [0, 0, 0.025], FINGER),
      joint(distal, intermediate, 'hand', label, [0, 0, 0.020], FINGER)
    );
  }
  definitions.push(
    joint(`thigh_${side}`, 'pelvis', 'lower_limb', label, [sign * 0.095, -0.08, 0]),
    joint(`calf_${side}`, `thigh_${side}`, 'lower_limb', label, [0, -0.42, 0], KNEE),
    joint(`ankle_${side}`, `calf_${side}`, 'foot', label, [0, -0.40, 0]),
    joint(`foot_${side}`, `ankle_${side}`, 'foot', label, [0, -0.035, 0.085]),
    joint(`ball_${side}`, `foot_${side}`, 'foot', label, [0, -0.005, 0.11]),
    joint(`toe_${side}`, `ball_${side}`, 'foot', label, [0, 0, 0.065])
  );
}

const JOINTS = Object.freeze(definitions);
const JOINT_BY_ID = new Map(JOINTS.map(item => [item.id, item]));
const MIRROR_SUFFIX = Object.freeze({ _l: '_r', _r: '_l' });

function assertFiniteVector(value, field) {
  if (!Array.isArray(value) || value.length !== 3 || value.some(number => typeof number !== 'number' || !Number.isFinite(number))) {
    throw new TypeError(`${field}_must_be_three_finite_numbers`);
  }
  return value.slice();
}

function validateRig(joints = JOINTS) {
  if (!Array.isArray(joints) || joints.length < 50) throw new TypeError('rig_requires_at_least_50_joints');
  const byId = new Map();
  for (const item of joints) {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) throw new TypeError('joint_id_invalid');
    if (byId.has(item.id)) throw new Error(`duplicate_joint:${item.id}`);
    byId.set(item.id, item);
    assertFiniteVector(item.restPosition, `rest_position:${item.id}`);
    assertFiniteVector(item.rotationMin, `rotation_min:${item.id}`);
    assertFiniteVector(item.rotationMax, `rotation_max:${item.id}`);
    for (let axis = 0; axis < 3; axis += 1) {
      if (item.rotationMin[axis] > item.rotationMax[axis]) throw new Error(`joint_limits_inverted:${item.id}`);
    }
    if (!['left', 'right', 'center'].includes(item.side)) throw new Error(`joint_side_invalid:${item.id}`);
  }
  if (!byId.has('root') || byId.get('root').parent !== null) throw new Error('root_joint_invalid');
  for (const item of joints) {
    if (item.id !== 'root' && (!item.parent || !byId.has(item.parent))) throw new Error(`joint_parent_missing:${item.id}`);
  }
  for (const item of joints) {
    const seen = new Set([item.id]);
    let parent = item.parent;
    while (parent !== null) {
      if (seen.has(parent)) throw new Error(`joint_cycle:${item.id}`);
      seen.add(parent);
      parent = byId.get(parent).parent;
    }
  }
  return Object.freeze({ valid: true, jointCount: joints.length, root: 'root' });
}

function mirrorJointId(id) {
  if (typeof id !== 'string' || !JOINT_BY_ID.has(id)) throw new Error('joint_unknown');
  if (id.endsWith('_l')) return id.slice(0, -2) + MIRROR_SUFFIX._l;
  if (id.endsWith('_r')) return id.slice(0, -2) + MIRROR_SUFFIX._r;
  return id;
}

function createNeutralPose() {
  return Object.freeze({
    schema: POSE_SCHEMA,
    rigId: RIG_ID,
    rigVersion: 1,
    joints: Object.freeze(JOINTS.map(item => Object.freeze({
      jointId: item.id,
      rotation: Object.freeze([0, 0, 0]),
      translation: Object.freeze([0, 0, 0]),
      scale: Object.freeze([1, 1, 1])
    })))
  });
}

function validatePose(pose, options = {}) {
  const allowPartial = options.allowPartial === true;
  if (!pose || typeof pose !== 'object' || Array.isArray(pose)) throw new TypeError('pose_invalid');
  if (pose.schema !== POSE_SCHEMA || pose.rigId !== RIG_ID || pose.rigVersion !== 1) throw new Error('pose_version_mismatch');
  if (!Array.isArray(pose.joints) || pose.joints.length < 1 || pose.joints.length > JOINTS.length) throw new Error('pose_joint_count_invalid');
  const seen = new Set();
  const normalized = [];
  for (const target of pose.joints) {
    if (!target || typeof target !== 'object' || Array.isArray(target)) throw new TypeError('pose_target_invalid');
    const def = JOINT_BY_ID.get(target.jointId);
    if (!def) throw new Error(`pose_joint_unknown:${String(target.jointId)}`);
    if (seen.has(target.jointId)) throw new Error(`pose_joint_duplicate:${target.jointId}`);
    seen.add(target.jointId);
    const rotation = assertFiniteVector(target.rotation, `rotation:${target.jointId}`);
    const translation = assertFiniteVector(target.translation, `translation:${target.jointId}`);
    const scale = assertFiniteVector(target.scale, `scale:${target.jointId}`);
    if (scale.some(value => value <= 0 || value > 100)) throw new Error(`pose_scale_out_of_range:${target.jointId}`);
    for (let axis = 0; axis < 3; axis += 1) {
      if (rotation[axis] < def.rotationMin[axis] || rotation[axis] > def.rotationMax[axis]) {
        throw new Error(`pose_rotation_out_of_range:${target.jointId}`);
      }
    }
    normalized.push(Object.freeze({
      jointId: target.jointId,
      rotation: Object.freeze(rotation),
      translation: Object.freeze(translation),
      scale: Object.freeze(scale)
    }));
  }
  if (!allowPartial && seen.size !== JOINTS.length) throw new Error('pose_incomplete');
  return Object.freeze({ schema: POSE_SCHEMA, rigId: RIG_ID, rigVersion: 1, joints: Object.freeze(normalized) });
}

function createPose(targets = []) {
  if (!Array.isArray(targets)) throw new TypeError('pose_targets_must_be_array');
  const byId = new Map(createNeutralPose().joints.map(item => [item.jointId, item]));
  const seen = new Set();
  for (const target of targets) {
    if (!target || typeof target !== 'object' || Array.isArray(target)) throw new TypeError('pose_target_invalid');
    if (!byId.has(target.jointId)) throw new Error(`pose_joint_unknown:${String(target.jointId)}`);
    if (seen.has(target.jointId)) throw new Error(`pose_joint_duplicate:${target.jointId}`);
    seen.add(target.jointId);
    const current = byId.get(target.jointId);
    byId.set(target.jointId, {
      ...current,
      rotation: target.rotation === undefined ? current.rotation : target.rotation,
      translation: target.translation === undefined ? current.translation : target.translation,
      scale: target.scale === undefined ? current.scale : target.scale
    });
  }
  return validatePose({ schema: POSE_SCHEMA, rigId: RIG_ID, rigVersion: 1, joints: Array.from(byId.values()) });
}

function createRigManifest() {
  return Object.freeze({
    schema: SCHEMA,
    rigId: RIG_ID,
    rigVersion: 1,
    coordinateSystem: COORDINATE_SYSTEM,
    units: 'meters',
    jointCount: JOINTS.length,
    joints: JOINTS
  });
}

validateRig();

module.exports = Object.freeze({
  SCHEMA,
  POSE_SCHEMA,
  RIG_ID,
  COORDINATE_SYSTEM,
  JOINTS,
  validateRig,
  mirrorJointId,
  createNeutralPose,
  createPose,
  validatePose,
  createRigManifest
});
