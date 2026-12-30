import { cosineSimilarity } from "./router.js";
export function normalizeVote(value) { return String(value ?? "").replace(/\s+/g," ").trim().normalize("NFC"); }
export function canonicalize(value) {
  if(Array.isArray(value)) return "["+value.map(canonicalize).join(",")+"]";
  if(value&&typeof value==="object") return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+canonicalize(value[k])).join(",")+"}";
  return JSON.stringify(value);
}
export function decideConsensus(votes,quorum=2,{similarityThreshold=0.85}={}) {
  if(!Array.isArray(votes)||!Number.isInteger(quorum)||quorum<1||!Number.isFinite(similarityThreshold)||similarityThreshold<0||similarityThreshold>1) throw new TypeError("invalid_consensus_input");
  const grouped=new Map();
  for(const vote of votes) {
    const text=normalizeVote(vote?.text);
    if(!text||typeof vote?.agent!=="string"||!vote.agent) continue;
    if(!grouped.has(text)) grouped.set(text,[]);
    grouped.get(text).push({agent:vote.agent,embedding:Array.isArray(vote.embedding)?vote.embedding:null});
  }
  const ranked=[...grouped.entries()].map(([text,records])=>({text,agents:[...new Set(records.map(x=>x.agent))].sort(),embeddings:records.map(x=>x.embedding).filter(Boolean)}))
    .sort((a,b)=>b.agents.length-a.agents.length||(a.text<b.text?-1:a.text>b.text?1:0));
  const winner=ranked[0];
  if(!winner||winner.agents.length<quorum) return {status:"NO_QUORUM",quorum,voteCount:votes.length,similarityThreshold,candidates:ranked.map(({text,agents})=>({text,agents})),decision:null};
  const similarity=winner.embeddings.length>=2?cosineSimilarity(winner.embeddings[0],winner.embeddings[1]):null;
  if(similarity!==null&&similarity<similarityThreshold) return {status:"DISAGREEMENT",quorum,voteCount:votes.length,similarity,similarityThreshold,candidates:ranked.map(({text,agents})=>({text,agents})),decision:null};
  return {status:"CONSENSUS",quorum,voteCount:votes.length,similarity,similarityThreshold,candidates:ranked.map(({text,agents})=>({text,agents})),decision:winner.text,supporters:winner.agents};
}
