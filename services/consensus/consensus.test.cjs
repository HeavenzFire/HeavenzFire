'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('./consensus.cjs');
const H=n=>n.toString(16).padStart(64,'0');
function proposal(extra={}){return C.createProposal({proposal_id:'proposal-at-c1',parent_hash:H(1),proposer_brain:'brain-origin',canonical_prompt_hash:H(2),temperature_milli:0,seed:4242,claims:[{claim_id:'claim-critical',text:'Critical claim is supported',critical:true},{claim_id:'claim-secondary',text:'Secondary claim is supported',critical:false}],evidence_hashes:[H(3)],created_utc:'2026-12-28T12:00:00.000Z',...extra});}
function vote(p,brain,verdict='AGREE',claims={},extra={}){return C.createVote(p,{voter_brain:brain,verdict,claim_verdicts:{'claim-critical':'AGREE','claim-secondary':'AGREE',...claims},evidence_hashes:[H(3)],tokens:128,inference_count:1,...extra});}
function receipt(p,votes,threshold=2){return C.createReceipt(p,votes,{quorum_threshold:threshold});}

test('AT-C1 agreement commits deterministically independent of vote input order',()=>{
 const p=proposal(),v=[vote(p,'brain-b'),vote(p,'brain-a')],r=receipt(p,v,2);
 assert.equal(r.status,'COMMITTED');assert.equal(r.tally.agree,2);assert.equal(r.receipt_hash,receipt(p,[...v].reverse(),2).receipt_hash);
 assert.equal(C.verifyConsensus(p,v,r,{quorum_threshold:2}),true);
});
test('AT-C2 any critical claim REJECT quarantines despite aggregate agreement',()=>{
 const p=proposal(),v=[vote(p,'brain-a'),vote(p,'brain-b','REJECT',{'claim-critical':'REJECT'}),vote(p,'brain-c')],r=receipt(p,v,2);
 assert.equal(r.tally.agree,2);assert.equal(r.status,'QUARANTINED');
});
test('AT-C3 proposal, vote, and receipt tampering are detected',()=>{
 const p=proposal(),v=vote(p,'brain-a'),r=receipt(p,[v],1);
 assert.throws(()=>C.verifyProposal({...p,seed:9}),{code:'PROPOSAL_TAMPERED'});
 assert.throws(()=>C.verifyVote(p,{...v,tokens:999}),{code:'VOTE_TAMPERED'});
 assert.throws(()=>C.verifyReceipt({...r,status:r.status==='COMMITTED'?'QUARANTINED':'COMMITTED'}),{code:'RECEIPT_TAMPERED'});
});
test('AT-C4 votes cannot be replayed across proposals',()=>{
 const p1=proposal(),p2=proposal({proposal_id:'proposal-at-c4',seed:99}),v=vote(p1,'brain-a');
 assert.throws(()=>C.verifyVote(p2,v),{code:'REPLAY_OR_PROPOSAL_MISMATCH'});
});
test('AT-C5 canonical prompt drift invalidates vote binding',()=>{
 const p=proposal(),v=vote(p,'brain-a'),drift=proposal({canonical_prompt_hash:H(55)});
 assert.throws(()=>C.verifyVote(drift,v),{code:'REPLAY_OR_PROPOSAL_MISMATCH'});
 assert.throws(()=>vote(p,'brain-b','AGREE',{}, {canonical_prompt_hash:H(56)}),{code:'PROMPT_DRIFT'});
});
test('AT-C6 loss of quorum quarantines',()=>{
 const p=proposal(),r=receipt(p,[vote(p,'brain-a')],2);
 assert.equal(r.status,'QUARANTINED');assert.equal(r.tally.eligible_votes,1);
});
test('AT-C7 claim and overall ties use lexicographically first voter brain',()=>{
 const p=proposal(),v=[vote(p,'brain-z','AGREE',{'claim-secondary':'REJECT'}),vote(p,'brain-a','AGREE',{'claim-secondary':'AGREE'})];
 const r=C.tally(p,v,{quorum_threshold:2});
 assert.equal(r.tally.claims['claim-secondary'].resolved,'AGREE');assert.equal(r.tally.claims['claim-secondary'].tie_break,'LEXICOGRAPHIC_VOTER_BRAIN');
 assert.deepEqual(r.ordered_voter_brains,['brain-a','brain-z']);
 const overall=C.tally(p,[vote(p,'brain-z','AGREE'),vote(p,'brain-a','REJECT')],{quorum_threshold:1});
 assert.equal(overall.tally.resolution,'REJECT');assert.equal(overall.status,'QUARANTINED');
});
test('AT-C8 each accepted vote has exactly one named inference and duplicate brain is rejected',()=>{
 const p=proposal(),v=vote(p,'brain-a');
 assert.equal(v.inference_count,1);assert.equal(v.tokens,128);
 assert.throws(()=>vote(p,'brain-b','AGREE',{}, {inference_count:0}),{code:'NAMED_INFERENCE_COUNT_REQUIRED'});
 assert.throws(()=>C.tally(p,[v,v],{quorum_threshold:2}),{code:'DUPLICATE_VOTER_BRAIN'});
});
test('dissent is proposal-bound and validates disputed claim identifiers',()=>{
 const p=proposal();
 assert.deepEqual(C.createDissent(p,{brain:'brain-c',disputed_claim_ids:['claim-critical'],reason_code:'EVIDENCE_GAP'}),{proposal_hash:p.proposal_hash,brain:'brain-c',disputed_claim_ids:['claim-critical'],reason_code:'EVIDENCE_GAP'});
 assert.throws(()=>C.createDissent(p,{brain:'brain-c',disputed_claim_ids:['missing'],reason_code:'EVIDENCE_GAP'}),{code:'UNKNOWN_DISPUTED_CLAIM'});
});
test('votes cannot cite evidence outside the proposal evidence manifest',()=>{
 const p=proposal();
 assert.throws(()=>vote(p,'brain-a','AGREE',{}, {evidence_hashes:[H(99)]}),{code:'EVIDENCE_SET_DRIFT'});
});
