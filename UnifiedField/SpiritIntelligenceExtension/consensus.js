import { cosineSimilarity } from "./router.js";
export function normalizeVote(value) { return String(value ?? "").replace(/\s+/g," ").trim().normalize("NFC"); }
export function canonicalize(value) {
  if(Array.isArray(value)) return "["+value.map(canonicalize).join(",")+"]";
  if(value&&typeof value==="object") return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+canonicalize(value[k])).join(",")+"}";
  return JSON.stringify(value);
}
export function decideConsensus(votes,quorum=2,{similarityThreshold=0.85}={}) {
  if(!Array.isArray(votes)||!Number.isInteger(quorum)||quorum<1||!Number.isFinite(similarityThreshold)||similarityThreshold<0||similarityThreshold>1) throw new TypeError("invalid_consensus_input");
  const valid=votes.map(v=>({agent:typeof v?.agent==="string"?v.agent:"",text:normalizeVote(v?.text),embedding:Array.isArray(v?.embedding)?v.embedding:null}))
    .filter(v=>v.agent&&v.text).sort((a,b)=>(a.text<b.text?-1:a.text>b.text?1:0)||(a.agent<b.agent?-1:a.agent>b.agent?1:0));
  const clusters=[];
  for(const vote of valid) {
    let match=null;
    for(const cluster of clusters) {
      const representative=cluster.votes[0];
      const similarity=vote.embedding&&representative.embedding?cosineSimilarity(vote.embedding,representative.embedding):null;
      if(vote.text===representative.text||(similarity!==null&&similarity>=similarityThreshold)){match=cluster;break;}
    }
    if(match) match.votes.push(vote); else clusters.push({votes:[vote]});
  }
  const ranked=clusters.map(c=>({texts:[...new Set(c.votes.map(v=>v.text))].sort(),agents:[...new Set(c.votes.map(v=>v.agent))].sort(),embeddings:c.votes.map(v=>v.embedding).filter(Boolean)}))
    .sort((a,b)=>b.agents.length-a.agents.length||((a.texts[0]||"")<(b.texts[0]||"")?-1:(a.texts[0]||"")>(b.texts[0]||"")?1:0));
  const winner=ranked[0],uniqueVotes=winner?.agents.length||0;
  if(!winner||uniqueVotes<quorum) return {status:"NO_QUORUM",quorum,voteCount:valid.length,similarityThreshold,candidates:ranked.map(({texts,agents})=>({texts,agents})),decision:null};
  let similarity=null;
  if(winner.embeddings.length>=2) {
    const scores=[];
    for(let i=0;i<winner.embeddings.length;i++) for(let j=i+1;j<winner.embeddings.length;j++){const score=cosineSimilarity(winner.embeddings[i],winner.embeddings[j]);if(score!==null)scores.push(score);}
    if(scores.length) similarity=Math.min(...scores);
  }
  if(similarity!==null&&similarity<similarityThreshold) return {status:"DISAGREEMENT",quorum,voteCount:valid.length,similarity,similarityThreshold,candidates:ranked.map(({texts,agents})=>({texts,agents})),decision:null};
  return {status:"CONSENSUS",quorum,voteCount:valid.length,similarity,similarityThreshold,candidates:ranked.map(({texts,agents})=>({texts,agents})),decision:winner.texts[0],supporters:winner.agents};
}
