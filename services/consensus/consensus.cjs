'use strict';
const crypto = require('node:crypto');
const HASH = /^[a-f0-9]{64}$/;
const VERDICTS = ['AGREE','REJECT','ABSTAIN'];
const STATUSES = ['COMMITTED','QUARANTINED'];
const canonicalize = v => v === null || typeof v !== 'object' ? JSON.stringify(v) :
  Array.isArray(v) ? '[' + v.map(canonicalize).join(',') + ']' :
  '{' + Object.keys(v).sort().map(k => JSON.stringify(k)+':'+canonicalize(v[k])).join(',') + '}';
const sha256 = v => crypto.createHash('sha256').update(typeof v === 'string' ? v : canonicalize(v)).digest('hex');
function fail(code){const e=new Error(code);e.code=code;throw e;}
function str(v,c){if(typeof v!=='string'||!v.trim())fail(c);}
function hash(v,c){if(typeof v!=='string'||!HASH.test(v))fail(c);}
function utc(v){if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v)||Number.isNaN(Date.parse(v))||new Date(Date.parse(v)).toISOString()!==new Date(v).toISOString())fail('INVALID_CREATED_UTC');}
function uniq(a,c){if(!Array.isArray(a)||a.some(x=>typeof x!=='string'||!x.trim()))fail(c);const b=[...a].sort();if(new Set(b).size!==b.length)fail(c);return b;}
function without(o,k){const x={...o};delete x[k];return x;}
function claimsCheck(a){if(!Array.isArray(a)||!a.length)fail('INVALID_CLAIMS');const ids=new Set();for(const c of a){if(!c||typeof c!=='object'||Array.isArray(c))fail('INVALID_CLAIM');str(c.claim_id,'INVALID_CLAIM_ID');str(c.text,'INVALID_CLAIM_TEXT');if(typeof c.critical!=='boolean'||ids.has(c.claim_id))fail('INVALID_CLAIM');ids.add(c.claim_id);}}
function verifyProposal(p){
 if(!p||typeof p!=='object')fail('INVALID_PROPOSAL');hash(p.proposal_hash,'INVALID_PROPOSAL_HASH');
 if(sha256(without(p,'proposal_hash'))!==p.proposal_hash)fail('PROPOSAL_TAMPERED');
 str(p.proposal_id,'INVALID_PROPOSAL_ID');hash(p.parent_hash,'INVALID_PARENT_HASH');str(p.proposer_brain,'INVALID_PROPOSER_BRAIN');
 hash(p.canonical_prompt_hash,'INVALID_CANONICAL_PROMPT_HASH');if(p.temperature_milli!==0)fail('NON_DETERMINISTIC_TEMPERATURE');
 if(!Number.isSafeInteger(p.seed)||p.seed<0)fail('INVALID_SEED');claimsCheck(p.claims);uniq(p.evidence_hashes,'INVALID_EVIDENCE_HASHES').forEach(x=>hash(x,'INVALID_EVIDENCE_HASH'));utc(p.created_utc);return true;
}
function createProposal(x){
 if(!x||typeof x!=='object')fail('INVALID_PROPOSAL');str(x.proposer_brain,'INVALID_PROPOSER_BRAIN');hash(x.parent_hash,'INVALID_PARENT_HASH');hash(x.canonical_prompt_hash,'INVALID_CANONICAL_PROMPT_HASH');
 if(x.temperature_milli!==0)fail('NON_DETERMINISTIC_TEMPERATURE');if(!Number.isSafeInteger(x.seed)||x.seed<0)fail('INVALID_SEED');claimsCheck(x.claims);
 const p={proposal_id:x.proposal_id||crypto.randomUUID(),parent_hash:x.parent_hash,proposer_brain:x.proposer_brain,canonical_prompt_hash:x.canonical_prompt_hash,temperature_milli:0,seed:x.seed,claims:x.claims.map(c=>({claim_id:c.claim_id,text:c.text,critical:c.critical})),evidence_hashes:uniq(x.evidence_hashes,'INVALID_EVIDENCE_HASHES'),created_utc:x.created_utc};
 p.evidence_hashes.forEach(h=>hash(h,'INVALID_EVIDENCE_HASH'));utc(p.created_utc);str(p.proposal_id,'INVALID_PROPOSAL_ID');p.proposal_hash=sha256(p);return Object.freeze(p);
}
function verifyVote(p,v){
 verifyProposal(p);if(!v||v.proposal_hash!==p.proposal_hash)fail('REPLAY_OR_PROPOSAL_MISMATCH');if(v.canonical_prompt_hash!==p.canonical_prompt_hash)fail('PROMPT_DRIFT');
 if(v.inference_count!==1||!Number.isSafeInteger(v.tokens)||v.tokens<0)fail('INVALID_INFERENCE_ACCOUNTING');hash(v.vote_hash,'INVALID_VOTE_HASH');if(sha256(without(v,'vote_hash'))!==v.vote_hash)fail('VOTE_TAMPERED');
 str(v.voter_brain,'INVALID_VOTER_BRAIN');if(v.voter_brain===p.proposer_brain)fail('PROPOSER_CANNOT_SELF_VOTE');if(!VERDICTS.includes(v.verdict))fail('INVALID_VERDICT');
 const ids=p.claims.map(c=>c.claim_id).sort();if(canonicalize(Object.keys(v.claim_verdicts||{}).sort())!==canonicalize(ids))fail('CLAIM_SET_DRIFT');
 for(const id of ids)if(!VERDICTS.includes(v.claim_verdicts[id]))fail('INVALID_CLAIM_VERDICT');
 const ev=uniq(v.evidence_hashes,'INVALID_EVIDENCE_HASHES');ev.forEach(h=>hash(h,'INVALID_EVIDENCE_HASH'));const allowed=new Set(p.evidence_hashes);if(ev.some(h=>!allowed.has(h)))fail('EVIDENCE_SET_DRIFT');return true;
}
function createVote(p,x){
 verifyProposal(p);str(x&&x.voter_brain,'INVALID_VOTER_BRAIN');if(x.voter_brain===p.proposer_brain)fail('PROPOSER_CANNOT_SELF_VOTE');if(!VERDICTS.includes(x.verdict))fail('INVALID_VERDICT');
 if(x.proposal_hash!==undefined&&x.proposal_hash!==p.proposal_hash)fail('PROMPT_OR_PROPOSAL_DRIFT');const ph=x.canonical_prompt_hash||p.canonical_prompt_hash;hash(ph,'INVALID_CANONICAL_PROMPT_HASH');if(ph!==p.canonical_prompt_hash)fail('PROMPT_DRIFT');
 if(!x.claim_verdicts||typeof x.claim_verdicts!=='object'||Array.isArray(x.claim_verdicts))fail('INVALID_CLAIM_VERDICTS');
 const ids=p.claims.map(c=>c.claim_id).sort();if(canonicalize(Object.keys(x.claim_verdicts).sort())!==canonicalize(ids))fail('CLAIM_SET_DRIFT');for(const id of ids)if(!VERDICTS.includes(x.claim_verdicts[id]))fail('INVALID_CLAIM_VERDICT');
 const ev=uniq(x.evidence_hashes,'INVALID_EVIDENCE_HASHES');ev.forEach(h=>hash(h,'INVALID_EVIDENCE_HASH'));const allowed=new Set(p.evidence_hashes);if(ev.some(h=>!allowed.has(h)))fail('EVIDENCE_SET_DRIFT');
 if(!Number.isSafeInteger(x.tokens)||x.tokens<0)fail('INVALID_TOKEN_COUNT');if(x.inference_count!==1)fail('NAMED_INFERENCE_COUNT_REQUIRED');
 const v={proposal_hash:p.proposal_hash,canonical_prompt_hash:ph,voter_brain:x.voter_brain,verdict:x.verdict,claim_verdicts:Object.fromEntries(Object.entries(x.claim_verdicts).sort(([a],[b])=>a.localeCompare(b))),evidence_hashes:ev,tokens:x.tokens,inference_count:1};
 v.vote_hash=sha256(v);return Object.freeze(v);
}
function createDissent(p,x){verifyProposal(p);str(x.brain,'INVALID_DISSENT_BRAIN');const ids=uniq(x.disputed_claim_ids,'INVALID_DISPUTED_CLAIMS');const known=new Set(p.claims.map(c=>c.claim_id));if(ids.some(id=>!known.has(id)))fail('UNKNOWN_DISPUTED_CLAIM');str(x.reason_code,'INVALID_REASON_CODE');return Object.freeze({proposal_hash:p.proposal_hash,brain:x.brain,disputed_claim_ids:ids,reason_code:x.reason_code});}
function tally(p,votes,{quorum_threshold}={}){
 verifyProposal(p);if(!Array.isArray(votes))fail('INVALID_VOTES');if(!Number.isSafeInteger(quorum_threshold)||quorum_threshold<1)fail('INVALID_QUORUM_THRESHOLD');
 const seen=new Set(),valid=votes.map(v=>{verifyVote(p,v);if(seen.has(v.voter_brain))fail('DUPLICATE_VOTER_BRAIN');seen.add(v.voter_brain);return v;}).sort((a,b)=>a.voter_brain.localeCompare(b.voter_brain));
 const t={eligible_votes:valid.length,quorum_threshold,agree:0,reject:0,abstain:0,claims:{}};
 for(const v of valid)t[v.verdict.toLowerCase()]++;
 let criticalReject=false;
 for(const c of [...p.claims].sort((a,b)=>a.claim_id.localeCompare(b.claim_id))){
  const counts={AGREE:0,REJECT:0,ABSTAIN:0};for(const v of valid)counts[v.claim_verdicts[c.claim_id]]++;
  const max=Math.max(...Object.values(counts)),ties=Object.keys(counts).filter(k=>counts[k]===max).sort();let resolved=ties[0];
  if(ties.length>1){const first=valid.find(v=>ties.includes(v.claim_verdicts[c.claim_id]));if(first)resolved=first.claim_verdicts[c.claim_id];}
  if(c.critical&&counts.REJECT>0)criticalReject=true;
  t.claims[c.claim_id]={counts,resolved,tie_break:ties.length>1?'LEXICOGRAPHIC_VOTER_BRAIN':null};
 }
 const max=Math.max(t.agree,t.reject,t.abstain),ties=['AGREE','REJECT','ABSTAIN'].filter(k=>t[k.toLowerCase()]===max);let resolution=ties[0];
 if(ties.length>1){const first=valid.find(v=>ties.includes(v.verdict));if(first)resolution=first.verdict;}
 t.resolution=resolution;t.tie_break=ties.length>1?'LEXICOGRAPHIC_VOTER_BRAIN':null;
 const quorum_met=valid.length>=quorum_threshold,status=!quorum_met||criticalReject||t.agree<quorum_threshold||resolution!=='AGREE'?'QUARANTINED':'COMMITTED';
 return {status,quorum_met,critical_reject:criticalReject,tally:t,ordered_voter_brains:valid.map(v=>v.voter_brain)};
}
function createReceipt(p,votes,opts={}){
 const r=tally(p,votes,opts),prev=opts.prev_receipt_hash??null,vortex=opts.vortex_receipt_hash??null;
 if(prev!==null)hash(prev,'INVALID_PREV_RECEIPT_HASH');if(vortex!==null)hash(vortex,'INVALID_VORTEX_RECEIPT_HASH');
 const out={proposal_hash:p.proposal_hash,quorum_threshold:opts.quorum_threshold,tally:r.tally,prev_receipt_hash:prev,vortex_receipt_hash:vortex,status:r.status};out.receipt_hash=sha256(out);return Object.freeze(out);
}
function verifyReceipt(r){if(!r||!STATUSES.includes(r.status))fail('INVALID_RECEIPT');hash(r.proposal_hash,'INVALID_PROPOSAL_HASH');hash(r.receipt_hash,'INVALID_RECEIPT_HASH');if(sha256(without(r,'receipt_hash'))!==r.receipt_hash)fail('RECEIPT_TAMPERED');if(!Number.isSafeInteger(r.quorum_threshold)||r.quorum_threshold<1)fail('INVALID_QUORUM_THRESHOLD');return true;}
function verifyConsensus(p,v,r,opts={}){verifyProposal(p);const expected=createReceipt(p,v,{...opts,quorum_threshold:r.quorum_threshold,prev_receipt_hash:r.prev_receipt_hash,vortex_receipt_hash:r.vortex_receipt_hash});verifyReceipt(r);if(expected.receipt_hash!==r.receipt_hash)fail('CONSENSUS_RECEIPT_MISMATCH');return true;}
module.exports={canonicalize,sha256,createProposal,verifyProposal,createVote,verifyVote,createDissent,tally,createReceipt,verifyReceipt,verifyConsensus};
