'use strict';

const SEMANTIC_LIMITATION = 'The local Haar/HOG detectors return geometric boxes only; they do not establish identity, emotion, intent, object semantics, or scene understanding.';

function applyVisionAbstention(detectorResult) {
  const result = detectorResult && typeof detectorResult === 'object' && !Array.isArray(detectorResult)
    ? detectorResult
    : { ok: false, error: 'invalid_vision_result' };
  return {
    ...result,
    semanticDecision: 'ABSTAIN',
    semanticReason: SEMANTIC_LIMITATION,
    semanticCapabilities: Object.freeze({
      faceGeometry: 'detected_or_not_detected',
      personGeometry: 'detected_or_not_detected',
      identity: 'unsupported',
      emotion: 'unsupported',
      intent: 'unsupported',
      sceneUnderstanding: 'unsupported'
    })
  };
}

module.exports = { applyVisionAbstention, SEMANTIC_LIMITATION };
