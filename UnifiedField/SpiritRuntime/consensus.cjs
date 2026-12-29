'use strict';
const {sha256}=require('../NativeCore/canonical.cjs');
const {validateConsensusVote,validateConsensusDecision}=require('./schemas.cjs');
function makeVote({proposalHash,voterId,weight=1,verdict='AGREE',createdUtc}){const body={proposalHash,voterId,weight,verdict,createdUtc};const vote={...body,voteHash:sha256(body)};validateConsensusVote(vote);return Object.freeze(vote);}
function decide(votes){
 if(!Array.isArray(votes))throw new TypeError('votes must be array');
 const ordered=[...votes].sort((a,b)=>a.voterId<b.voterId?-1:a.voterId>b.voterId?1:0),seen=new Set();
 for(const v of ordered){validateConsensusVote(v);if(seen.has(v.voterId))throw new Error('DUPLICATE_VOTER');seen.add(v.voterId);const {proposalHash,voterId,weight,verdict,createdUtc}=v;if(sha256({proposalHash,voterId,weight,verdict,createdUtc})!==v.voteHash)throw new Error('VOTE_HASH_MISMATCH');}
 const totals=new Map();let totalWeight=0;
 for(const v of ordered){totalWeight+=v.weight;const t=totals.get(v.proposalHash)||{weight:0};if(v.verdict==='AGREE')t.weight+=v.weight;totals.set(v.proposalHash,t);}
 const ranked=[...totals.entries()].sort((a,b)=>b[1].weight-a[1].weight||(a[0]<b[0]?-1:a[0]>b[0]?1:0));
 const [proposalHash,stats]=ranked[0],approved=ordered.filter(v=>v.proposalHash===proposalHash&&v.verdict==='AGREE').length>=3&&totalWeight>0&&stats.weight/totalWeight>=0.67;
 const body={proposalHash,voteCount:ordered.length,totalWeight,approvalWeight:stats.weight,outcome:approved?'ACCEPT':'NO_QUORUM',voters:ordered.map(v=>({voterId:v.voterId,proposalHash:v.proposalHash,weight:v.weight,verdict:v.verdict,voteHash:v.voteHash}))};
 const decision={...body,decisionHash:sha256(body)};validateConsensusDecision(decision);return Object.freeze(decision);
}
module.exports={makeVote,decide};
