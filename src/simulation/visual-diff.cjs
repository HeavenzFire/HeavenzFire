'use strict';

const { createHash } = require('node:crypto');

function validateFrame(frame, name) {
  if (!frame || !Number.isInteger(frame.width) || frame.width < 1 || !Number.isInteger(frame.height) || frame.height < 1) throw new TypeError(`${name} requires positive integer width and height`);
  if (!(frame.data instanceof Uint8Array) || frame.data.length !== frame.width * frame.height * 4) throw new TypeError(`${name}.data must be a Uint8Array containing width * height * 4 RGBA bytes`);
  return frame;
}

function compareFrames(reference, actual, options = {}) {
  validateFrame(reference, 'reference'); validateFrame(actual, 'actual');
  if (reference.width !== actual.width || reference.height !== actual.height) {
    return { equal: false, compatible: false, passed: false, reason: 'dimension_mismatch', reference: { width: reference.width, height: reference.height }, actual: { width: actual.width, height: actual.height } };
  }
  const channelTolerance = options.channelTolerance ?? 0;
  const pixelThreshold = options.pixelThreshold ?? 0;
  const maxDifferentPixels = options.maxDifferentPixels ?? 0;
  if (![channelTolerance, pixelThreshold, maxDifferentPixels].every(Number.isFinite) || channelTolerance < 0 || channelTolerance > 255 || pixelThreshold < 0 || pixelThreshold > 255 || !Number.isSafeInteger(maxDifferentPixels) || maxDifferentPixels < 0) throw new RangeError('Invalid visual-diff tolerance');
  const totalPixels = reference.width * reference.height;
  let differentPixels = 0, totalAbsoluteError = 0, maxChannelError = 0;
  const diff = Buffer.alloc(totalPixels * 4);
  for (let p = 0; p < totalPixels; p++) {
    let pixelError = 0;
    for (let c = 0; c < 4; c++) {
      const i = p * 4 + c, delta = Math.abs(reference.data[i] - actual.data[i]);
      pixelError = Math.max(pixelError, delta); totalAbsoluteError += delta; maxChannelError = Math.max(maxChannelError, delta);
      diff[i] = c === 3 ? 255 : Math.min(255, delta * 4);
    }
    if (pixelError > channelTolerance && pixelError > pixelThreshold) differentPixels++;
  }
  const changedRatio = differentPixels / totalPixels;
  return {
    equal: differentPixels === 0,
    compatible: true,
    passed: differentPixels <= maxDifferentPixels,
    width: reference.width, height: reference.height, totalPixels, differentPixels,
    changedRatio, changedPercent: Number((changedRatio * 100).toFixed(6)),
    meanAbsoluteChannelError: Number((totalAbsoluteError / (totalPixels * 4)).toFixed(6)),
    maxChannelError,
    referenceSha256: createHash('sha256').update(Buffer.from(reference.data)).digest('hex'),
    actualSha256: createHash('sha256').update(Buffer.from(actual.data)).digest('hex'),
    diffRgba: diff
  };
}

module.exports = { compareFrames, validateFrame };
