const MAX_DOCS=64,MAX_CHARS=64*1024;
export class LocalRagAdapter{
 #documents=new Map();
 add({id,name,text,source='user-attached'}){
  if(typeof id!=='string'||!id||typeof text!=='string')throw new TypeError('INVALID_RAG_DOCUMENT');
  if(text.length>MAX_CHARS)throw new RangeError('RAG_DOCUMENT_TOO_LARGE');
  if(!this.#documents.has(id)&&this.#documents.size>=MAX_DOCS)throw new RangeError('RAG_INDEX_FULL');
  const chunks=text.split(/\n\s*\n/).flatMap(block=>{const clean=block.trim();if(!clean)return[];const parts=[];for(let i=0;i<clean.length;i+=1200)parts.push(clean.slice(i,i+1200));return parts;});
  this.#documents.set(id,{id,name:String(name||'document').slice(0,255),source,chunks});return{id,chunks:chunks.length};
 }
 search(query,{limit=5}={}){
  const terms=[...new Set(String(query||'').toLowerCase().match(/[\p{L}\p{N}_-]{2,}/gu)||[])];if(!terms.length)return[];
  const hits=[];for(const doc of this.#documents.values())for(const[index,text]of doc.chunks.entries()){
   const lower=text.toLowerCase(),score=terms.reduce((n,t)=>n+(lower.includes(t)?1:0),0);
   if(score)hits.push({id:doc.id,name:doc.name,source:doc.source,chunk:index,score,text});
  }return hits.sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name)).slice(0,Math.max(1,Math.min(limit,10)));
 }
 list(){return[...this.#documents.values()].map(({id,name,source,chunks})=>({id,name,source,chunks:chunks.length}));}
 clear(){this.#documents.clear();}
}
