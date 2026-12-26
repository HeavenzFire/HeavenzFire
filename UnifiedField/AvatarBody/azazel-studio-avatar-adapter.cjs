'use strict';

const rig = require('../AvatarKernel/avatar-rig.cjs');

function createAzazelStudioAvatarAdapter(options = {}) {
  const readBodyState = typeof options.getBodyState === 'function' ? options.getBodyState : () => null;
  let pose = rig.createNeutralPose();
  let revision = 0;

  function getSnapshot() {
    const bodyState = readBodyState();
    return Object.freeze({
      schema: 'heavenzfire.azazel-studio-avatar-snapshot.v1',
      rig: rig.createRigManifest(),
      pose,
      poseRevision: revision,
      body: bodyState && typeof bodyState === 'object' ? bodyState : null,
      capabilities: Object.freeze({
        articulatedPoseData: true,
        bodyRuntimeReadOnly: true,
        rendererAttached: false,
        skinnedMeshAttached: false,
        physicalActuationEnabled: false
      })
    });
  }

  function setPose(candidate) {
    const validated = rig.validatePose(candidate);
    pose = validated;
    revision += 1;
    return getSnapshot();
  }

  function resetPose() {
    pose = rig.createNeutralPose();
    revision += 1;
    return getSnapshot();
  }

  return Object.freeze({ getSnapshot, setPose, resetPose });
}

module.exports = Object.freeze({ createAzazelStudioAvatarAdapter });
