'use strict';

// Einstein-inspired AI persona avatar rig.
// Acoustic identity is intentionally out of scope: any speech layer must use
// Zachary Dakota Hulse's separately authorized voice only. No Einstein voice
// imitation, reference audio, or third-party voice model is permitted here.

const AXES = Object.freeze(['x', 'y', 'z']);
const DEG = 1;

function limits(x, y, z) {
  return Object.freeze({ x: Object.freeze(x), y: Object.freeze(y), z: Object.freeze(z) });
}

const JOINTS = Object.freeze({
  root: { parent: null, limits: limits([-20, 20], [-180, 180], [-20, 20]) },
  pelvis: { parent: 'root', limits: limits([-20, 20], [-25, 25], [-15, 15]) },
  spineLower: { parent: 'pelvis', limits: limits([-25, 25], [-25, 25], [-20, 20]) },
  spineUpper: { parent: 'spineLower', limits: limits([-25, 25], [-35, 35], [-20, 20]) },
  chest: { parent: 'spineUpper', limits: limits([-20, 20], [-30, 30], [-20, 20]) },
  neck: { parent: 'chest', limits: limits([-35, 45], [-60, 60], [-40, 40]) },
  head: { parent: 'neck', limits: limits([-45, 45], [-80, 80], [-50, 50]) },
  shoulder_L: { parent: 'chest', limits: limits([-45, 135], [-90, 90], [-90, 90]) },
  elbow_L: { parent: 'shoulder_L', limits: limits([0, 145], [-5, 5], [-5, 5]) },
  wrist_L: { parent: 'elbow_L', limits: limits([-70, 80], [-45, 45], [-45, 45]) },
  shoulder_R: { parent: 'chest', limits: limits([-45, 135], [-90, 90], [-90, 90]) },
  elbow_R: { parent: 'shoulder_R', limits: limits([0, 145], [-5, 5], [-5, 5]) },
  wrist_R: { parent: 'elbow_R', limits: limits([-70, 80], [-45, 45], [-45, 45]) },
  hip_L: { parent: 'pelvis', limits: limits([-30, 120], [-45, 45], [-35, 35]) },
  knee_L: { parent: 'hip_L', limits: limits([0, 135], [-5, 5], [-5, 5]) },
  ankle_L: { parent: 'knee_L', limits: limits([-35, 25], [-15, 15], [-20, 20]) },
  toe_L: { parent: 'ankle_L', limits: limits([-40, 40], [-10, 10], [-10, 10]) },
  hip_R: { parent: 'pelvis', limits: limits([-30, 120], [-45, 45], [-35, 35]) },
  knee_R: { parent: 'hip_R', limits: limits([0, 135], [-5, 5], [-5, 5]) },
  ankle_R: { parent: 'knee_R', limits: limits([-35, 25], [-15, 15], [-20, 20]) },
  toe_R: { parent: 'ankle_R', limits: limits([-40, 40], [-10, 10], [-10, 10]) }
});

const FINGERS = Object.freeze(['thumb', 'index', 'middle', 'ring', 'little']);
const SIDES = Object.freeze(['L', 'R']);
const HAND_JOINTS = Object.freeze(Object.fromEntries(SIDES.flatMap(side => {
  const palm = `palm_${side}`;
  const rows = [[palm, { parent: `wrist_${side}`, limits: limits([-25, 25], [-35, 35], [-25, 25]) }]];
  for (const finger of FINGERS) {
    const segments = finger === 'thumb' ? ['CMC', 'MCP', 'IP'] : ['MCP', 'PIP', 'DIP'];
    let parent = palm;
    for (let i = 0; i < segments.length; i += 1) {
      const name = `${finger}_${segments[i]}_${side}`;
      const flex = finger === 'thumb' ? (i === 0 ? [-25, 55] : [0, 75]) : (i === 0 ? [-10, 90] : [0, 110]);
      rows.push([name, { parent, limits: limits(flex, finger === 'thumb' ? [-35, 35] : [-8, 8], [-15, 15]) }]);
      parent = name;
    }
  }
  return rows;
})));

const FACE_CHANNELS = Object.freeze({
  jawOpen: [0, 1], jawForward: [-1, 1], jawLeft: [-1, 1],
  lipPucker: [0, 1], lipFunnel: [0, 1], mouthSmile_L: [0, 1], mouthSmile_R: [0, 1],
  mouthFrown_L: [0, 1], mouthFrown_R: [0, 1], cheekRaise_L: [0, 1], cheekRaise_R: [0, 1],
  browInnerUp: [0, 1], browOuterUp_L: [0, 1], browOuterUp_R: [0, 1],
  browDown_L: [0, 1], browDown_R: [0, 1], eyelidBlink_L: [0, 1], eyelidBlink_R: [0, 1],
  eyeGazeYaw: [-1, 1], eyeGazePitch: [-1, 1]
});

const BLENDSHAPES = Object.freeze([
  'neutral', 'smile', 'frown', 'surprise', 'concern', 'concentration',
  'joy', 'sadness', 'anger', 'disgust', 'fear', 'speech_aa', 'speech_ee',
  'speech_oh', 'blink_L', 'blink_R'
]);

const GESTURES = Object.freeze({
  open: Object.freeze({ thumb: [0.15, 0.1, 0.1], index: [0, 0, 0], middle: [0, 0, 0], ring: [0, 0, 0], little: [0, 0, 0] }),
  grip: Object.freeze({ thumb: [0.55, 0.65, 0.55], index: [0.75, 0.9, 0.85], middle: [0.75, 0.9, 0.85], ring: [0.75, 0.9, 0.85], little: [0.75, 0.9, 0.85] }),
  point: Object.freeze({ thumb: [0.4, 0.5, 0.4], index: [0, 0, 0], middle: [0.8, 0.95, 0.9], ring: [0.8, 0.95, 0.9], little: [0.8, 0.95, 0.9] })
});

function neutralPose() {
  const pose = {};
  for (const name of Object.keys(JOINTS)) pose[name] = [0, 0, 0];
  for (const name of Object.keys(HAND_JOINTS)) pose[name] = [0, 0, 0];
  return pose;
}
function neutralFace() {
  return Object.fromEntries(Object.keys(FACE_CHANNELS).map(name => [name, 0]));
}
function assertFiniteTriple(value, label) {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) {
    throw new TypeError(`${label} must be three finite rotation values`);
  }
}
function inRange(value, range) { return value >= range[0] && value <= range[1]; }

function createEinsteinAvatarRig() {
  let pose = neutralPose();
  let face = neutralFace();
  let blendshapes = Object.fromEntries(BLENDSHAPES.map(name => [name, name === 'neutral' ? 1 : 0]));
  const hands = { L: 'open', R: 'open' };
  const motionReady = Object.freeze(['walk', 'turn', 'reach', 'gesture', 'speak', 'express']);
  const surfaceBinding = Object.freeze({
    status: 'unbound_no_avatar_mesh_supplied',
    skeletonReady: true,
    skinWeightsVerified: false,
    rendererIntegrationVerified: false
  });

  function setJointRotation(name, rotation) {
    const joint = JOINTS[name] || HAND_JOINTS[name];
    if (!joint) throw new RangeError(`unknown joint: ${name}`);
    assertFiniteTriple(rotation, name);
    for (let i = 0; i < AXES.length; i += 1) {
      const axis = AXES[i];
      if (!inRange(rotation[i], joint.limits[axis])) throw new RangeError(`${name}.${axis} outside anatomical limit`);
    }
    pose = { ...pose, [name]: rotation.slice() };
    return getState();
  }
  function setHandGesture(side, gesture) {
    if (!SIDES.includes(side)) throw new RangeError('side must be L or R');
    if (!Object.hasOwn(GESTURES, gesture)) throw new RangeError('unsupported hand gesture');
    hands[side] = gesture;
    const config = GESTURES[gesture];
    const next = { ...pose };
    for (const finger of FINGERS) {
      const segments = finger === 'thumb' ? ['CMC', 'MCP', 'IP'] : ['MCP', 'PIP', 'DIP'];
      segments.forEach((segment, i) => {
        const jointName = `${finger}_${segment}_${side}`;
        const flex = config[finger][i] * (finger === 'thumb' ? 75 : 100);
        next[jointName] = [flex, 0, 0];
      });
    }
    pose = next;
    return getState();
  }
  function setFaceChannel(name, value) {
    const range = FACE_CHANNELS[name];
    if (!range) throw new RangeError(`unknown face channel: ${name}`);
    if (!Number.isFinite(value) || !inRange(value, range)) throw new RangeError(`face channel out of range: ${name}`);
    face = { ...face, [name]: value };
    return getState();
  }
  function setBlendshape(name, weight) {
    if (!BLENDSHAPES.includes(name)) throw new RangeError(`unknown blendshape: ${name}`);
    if (!Number.isFinite(weight) || weight < 0 || weight > 1) throw new RangeError('blendshape weight must be between 0 and 1');
    blendshapes = { ...blendshapes, [name]: weight };
    if (name !== 'neutral' && weight > 0) blendshapes.neutral = 0;
    return getState();
  }
  function setNeutralReadyPose() {
    pose = neutralPose();
    face = neutralFace();
    blendshapes = Object.fromEntries(BLENDSHAPES.map(name => [name, name === 'neutral' ? 1 : 0]));
    hands.L = 'open'; hands.R = 'open';
    return getState();
  }
  function getState() {
    return {
      schema: 'heavenzfire.einstein-avatar-rig.v1',
      persona: 'Einstein-inspired AI persona',
      acousticIdentity: 'Zachary Dakota Hulse voice only; no Einstein voice imitation',
      skeleton: { joints: { ...JOINTS, ...HAND_JOINTS }, count: Object.keys(JOINTS).length + Object.keys(HAND_JOINTS).length },
      pose: structuredClone(pose),
      hands: { ...hands },
      face: { channels: { ...face }, blendshapes: { ...blendshapes } },
      centerOfMass: { x: 0, y: 0, z: 0, status: 'neutral_reference_origin_not_physics_simulation' },
      movementCapabilities: motionReady.slice(),
      surfaceBinding: { ...surfaceBinding },
      physicalActuationEnabled: false
    };
  }
  return Object.freeze({ getState, setJointRotation, setHandGesture, setFaceChannel, setBlendshape, setNeutralReadyPose });
}

module.exports = { createEinsteinAvatarRig, JOINTS, HAND_JOINTS, FACE_CHANNELS, BLENDSHAPES, GESTURES };
