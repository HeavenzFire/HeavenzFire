'use strict';
const {sha256}=require('../NativeCore/canonical.cjs');
const {makeVote,decide}=require('./consensus.cjs');
function weightedConsensus({proposal,brains,createdUtc,reputation,capabilityWeight=()=>1,quorum=3}){if(!proposal||!Array.isArray(brains)||brains.length<quorum||typeof createdUtc!=='string'||typeof reputation!=='function')throw new TypeError('WEIGHTED_CONSENSUS_INPUT_INVALID');const proposalHash=sha256(proposal),unique=[...new Set(brains)].sort();if(unique.length<quorum)throw new Error('CONSENSUS_QUORUM_UNAVAILABLE');const votes=unique.map(voterId=>{const rep=Math.max(0,Math.min(1,Number(reputation(voterId))||0)),cap=Math.max(0,Number(capabilityWeight(voterId))||0),weight=Number((rep*cap).toFixed(8));return makeVote({proposalHash,voterId,weight,verdict:'AGREE',createdUtc});});return decide(votes);}
module.exports={weightedConsensus};
