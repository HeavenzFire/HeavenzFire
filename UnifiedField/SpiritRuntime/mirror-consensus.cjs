'use strict';
const { sha256 } = require('../NativeCore/canonical.cjs');
const { makeVote, decide } = require('./consensus.cjs');
function consensusAcrossBrains({ proposal, brains, createdUtc }) {
  if (!proposal || !Array.isArray(brains) || brains.length < 3 || typeof createdUtc !== 'string') throw new TypeError('MIRROR_CONSENSUS_INPUT_INVALID');
  const proposalHash = sha256(proposal);
  const unique = [...new Set(brains)].sort();
  const votes = unique.map(voterId => makeVote({ proposalHash, voterId, weight: 1, verdict: 'AGREE', createdUtc }));
  return decide(votes);
}
module.exports = { consensusAcrossBrains };
