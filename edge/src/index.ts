interface Env { SUPABASE_URL: string; SUPABASE_SERVICE_ROLE_KEY: string; VORTEX_EDGE_TOKEN: string; }
const MAX = 262144;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
async function sha(s:string):Promise<string>{const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");}
function canon(v:any):string { if(Array.isArray(v)) return "["+v.map(canon).join(",")+"]"; if(v&&typeof v==="object") return "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+canon(v[k])).join(",")+"}"; return JSON.stringify(v); }
async function db(env:Env,path:string,init:RequestInit={}) {
  return fetch(env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1/"+path,{...init,headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"content-type":"application/json",prefer:"return=representation",...(init.headers||{})}});
}
export default {
 async fetch(req:Request,env:Env):Promise<Response>{
  const u=new URL(req.url);
  if(req.method==="GET"&&u.pathname==="/v1/health") return json({ok:true,service:"heavenzfire-mcp",version:"v1"});
  if(!["/v1/receipts","/v1/receipts/head"].includes(u.pathname)) return json({error:"not_found"},404);
  if(req.headers.get("authorization")!=="Bearer "+env.VORTEX_EDGE_TOKEN) return json({error:"unauthorized"},401);
  if(req.method==="GET"&&u.pathname==="/v1/receipts/head"){
   const repo=u.searchParams.get("repo"),branch=u.searchParams.get("branch");
   if(repo!=="HeavenzFire/HeavenzFire"||!branch) return json({error:"invalid_query"},400);
   const r=await db(env,"receipt_chains?select=repo,branch,head_seq,head_hash&repo=eq."+encodeURIComponent(repo)+"&branch=eq."+encodeURIComponent(branch));
   if(!r.ok) return json({error:"ledger_unavailable"},503);
   const a=await r.json() as any[];return json(a[0]||{repo,branch,head_seq:0,head_hash:"GENESIS"});
  }
  if(req.method!=="POST") return json({error:"method_not_allowed"},404);
  const len=Number(req.headers.get("content-length")||0); if(len>MAX) return json({error:"too_large"},413);
  const raw=await req.text(); if(new TextEncoder().encode(raw).length>MAX) return json({error:"too_large"},413);
  let r:any;try{r=JSON.parse(raw);}catch{return json({error:"invalid_json"},400);}
  if(!r||r.repo!=="HeavenzFire/HeavenzFire"||typeof r.branch!=="string"||!Number.isInteger(r.seq)||!r.receipt_hash||!r.timestamp_utc) return json({error:"invalid_receipt"},400);
  const ts=Date.parse(r.timestamp_utc); if(!Number.isFinite(ts)) return json({error:"invalid_timestamp"},400);
  if(ts>Date.now()+300000) return json({error:"CLOCK_FUTURE"},400);
  const copy={...r};delete copy.receipt_hash;
  if(await sha(canon(copy))!==r.receipt_hash) return json({error:"hash_mismatch"},400);
  const key=req.headers.get("Idempotency-Key"); if(key!==r.receipt_hash) return json({error:"idempotency_key_mismatch"},400);
  const resp=await db(env,"rpc/insert_receipt",{method:"POST",body:JSON.stringify({p_receipt:r})});
  if(resp.status===409||resp.status===400) return json({error:"chain_conflict"},409);
  if(!resp.ok) return json({error:"ledger_unavailable"},503);
  const data=await resp.json();return json(data,data.status==="duplicate"?200:201);
 }
}
