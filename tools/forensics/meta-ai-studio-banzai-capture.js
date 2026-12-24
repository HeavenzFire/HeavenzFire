/* Read-only local DevTools helper. No network requests; no cookies, storage values,
 * request headers/bodies, account IDs, tokens, or response values are exported.
 * Paste only response text already visible in DevTools when using schemaCapture.
 */
(() => {
"use strict";
const PREFIX="for(;;);";
const TARGETS=["ds_user_id","banzai:last_storage_flush","signal_flush_timestamp","mutex_banzai","screen_time","pigeon_state","graph_logging","unified_cvc","ig_xsite_user_info","obid","vulture","dpr","wd","oidc_caa","epoch","c_user","__user","comet_loggedout"];
const safeKey=k=>{const s=String(k);return (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)||/^\d{6,}$/.test(s)||/^[a-f0-9]{16,}$/i.test(s)||/^[a-f0-9]{8}-[a-f0-9-]{27,}$/i.test(s)||/^(?:bearer\s+)?[A-Za-z0-9_-]{32,}\.?[A-Za-z0-9_-]*$/i.test(s))?"[dynamic-key-redacted]":s;};
const type=v=>v===null?"null":Array.isArray(v)?"array":typeof v;
const urlSafe=s=>{try{const u=new URL(s,location.href);return {host:u.host,path:u.pathname.split("/").map(p=>/^\d{6,}$/.test(p)||/^[a-f0-9]{16,}$/i.test(p)?":redacted":p).join("/")};}catch{return {host:"unparseable",path:":redacted"};}};
async function exportSafe(o,name){const bytes=new TextEncoder().encode(JSON.stringify(o,null,2));const h=await crypto.subtle.digest("SHA-256",bytes);const sha=Array.from(new Uint8Array(h),b=>b.toString(16).padStart(2,"0")).join("");const out={...o,sanitizedExportSha256:sha};const data=JSON.stringify(out,null,2);const a=document.createElement("a"),u=URL.createObjectURL(new Blob([data],{type:"application/json"}));a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1200);try{await navigator.clipboard.writeText(data);}catch{}console.log("Sanitized export SHA-256:",sha,out);return out;}
function inventory(root){const fields=[],presence=Object.fromEntries(TARGETS.map(k=>[k,false])),seen=new WeakSet();function walk(v,p,d){if(d>12||fields.length>=3000)return;if(v&&typeof v==="object"){if(seen.has(v))return;seen.add(v);if(Array.isArray(v)){fields.push({path:p,type:"array",count:v.length});for(let i=0;i<Math.min(v.length,5);i++)walk(v[i],p+"[]",d+1);}else{const ks=Object.keys(v);fields.push({path:p,type:"object",fieldCount:ks.length});for(const k of ks){if(TARGETS.includes(k))presence[k]=true;const q=p?p+"."+safeKey(k):safeKey(k),x=v[k];if(x&&typeof x==="object")walk(x,q,d+1);else fields.push({path:q,type:type(x)});}}}else fields.push({path:p,type:type(v)});}walk(root,"$",0);return {fields,presence};}
async function schemaCapture(){let raw=prompt("Paste ONLY the already-visible /ajax/bz response text. Do not paste headers, cookies, tokens, or unrelated content.");if(raw===null)return;const had=raw.startsWith(PREFIX);if(had)raw=raw.slice(PREFIX.length);let parsed;try{parsed=JSON.parse(raw);}catch{console.error("Parse failed; no export created. Check completeness and exact leading prefix.");return;}const x=inventory(parsed);await exportSafe({schema:"meta-ai-studio-banzai-schema.v1",capturedAt:new Date().toISOString(),endpointPath:"/ajax/bz",observedExactPrefix:had?PREFIX:null,parseMethod:"local parse of manually pasted already-visible DevTools response text",fields:x.fields,targetFieldNamePresence:x.presence,limits:["names/types/counts only","primitive values omitted","identifier-like dynamic keys redacted","array shape sampled from at most five elements","field names do not establish semantics"]},"meta-ai-studio-banzai-schema-sanitized.json");}
function provenanceCapture(){const u=prompt("Paste the visible Sources script URL (query and fragment removed in output).");if(!u)return;const src=prompt("Paste only relevant source text already visible in Sources; exclude secrets and runtime values.");if(src===null)return;const keys=TARGETS.slice(1),rows=[];src.split(/\r?\n/).forEach((line,i)=>keys.forEach(k=>{let at=0,n;while((n=line.indexOf(k,at))!==-1){const c=line.slice(Math.max(0,n-160),Math.min(line.length,n+k.length+220)),ops=[];if(/\.getItem\s*\(|\[['"]/.test(c))ops.push("POSSIBLE_READ");if(/\.setItem\s*\(|\]\s*=|\b(?:set|write|assign)\s*\(/.test(c))ops.push("POSSIBLE_WRITE_OR_DEFINE");if(/\.removeItem\s*\(|\bdelete\b/.test(c))ops.push("POSSIBLE_DELETE");rows.push({key:k,line:i+1,column:n+1,heuristics:ops.length?ops:["STRING_OR_IDENTIFIER_OCCURRENCE"],verifiedOperation:"NOT_ESTABLISHED"});at=n+k.length;}}));console.log({schema:"meta-ai-studio-banzai-provenance.v1",script:urlSafe(u),occurrences:rows,warning:"Heuristic only; manually verify definition/read/write/delete and call path. Occurrence is not network transmission."});}
function gpcRunCapture(){const condition=prompt("Condition: GPC_ON or GPC_OFF");if(!["GPC_ON","GPC_OFF"].includes(condition))return;const pair=prompt("Pair number 1–5"),run=prompt("Run label, e.g. P1-A"),req=prompt("Visible Network request count (number only)"),bz=prompt("/ajax/bz count (number only)"),scripts=prompt("document.scripts.length (number only)");console.log({schema:"meta-ai-studio-gpc-run.v1",capturedAt:new Date().toISOString(),pair,run,condition,navigatorGlobalPrivacyControl:typeof navigator.globalPrivacyControl==="boolean"?navigator.globalPrivacyControl:null,visibleRequests:/^\d+$/.test(req||"")?Number(req):null,ajaxBzCount:/^\d+$/.test(bz||"")?Number(bz):null,scriptElementCount:/^\d+$/.test(scripts||"")?Number(scripts):null,note:"Counts manually transcribed; helper does not inspect network payloads."});}

function keyNameInventory(){
 const terms=/falco|mutex|pigeon_state|banzai|signal_flush_timestamp|graph_logging|graph.?logging|unified_cvc|ig_xsite_user_info|\bobid\b|vulture|^dpr$|^wd$|oidc|caa|epoch|^c_user$|^__user$|^comet_loggedout$/i;
 const out=[];
 for(const [storeName,store] of [["localStorage",window.localStorage],["sessionStorage",window.sessionStorage]]){
  try{for(let i=0;i<store.length;i++){const k=store.key(i);if(k&&terms.test(k))out.push({storage:storeName,keyName:safeKey(k)});}}
  catch(e){out.push({storage:storeName,error:"STORAGE_KEY_ENUMERATION_UNAVAILABLE"});}
 }
 console.log({schema:"ig-storage-key-name-inventory.v1",capturedAt:new Date().toISOString(),keys:out,valuesRead:false,warning:"Key names only across separately labeled own-session surfaces. This does not prove meaning, use, writes, reads, authentication state, or network transmission."});
}
function iframeSrcInventory(){
 const rows=[];
 for(const f of Array.from(document.querySelectorAll("iframe"))){
  try{rows.push({src:urlSafe(f.getAttribute("src")||f.src),sandboxPresent:f.hasAttribute("sandbox")});}
  catch{rows.push({src:{host:"unavailable",path:":redacted"},sandboxPresent:null});}
 }
 console.log({schema:"ig-iframe-src-inventory.v1",capturedAt:new Date().toISOString(),iframeCount:rows.length,iframes:rows,warning:"Reads iframe src attributes only; does not inspect iframe documents, content, messages, or credentials."});
}
let pulseMarks=[],pulseActive=false;
function markPulse(){
 if(!pulseActive){console.warn("Start pulse sampler first: __metaBanzaiAudit.startPulseSampler()");return;}
 const now=performance.now();
 if(pulseMarks.length<10000)pulseMarks.push(now);
}
function startPulseSampler(){
 pulseMarks=[];pulseActive=true;
 console.info("Pulse sampler started. At each independently observed pulse, run __metaBanzaiAudit.markPulse(). Uses performance.now(); records timestamps locally in memory only.");
}
function stopPulseSampler(){
 pulseActive=false;
 const intervals=[];
 for(let i=1;i<pulseMarks.length;i++)intervals.push(Number((pulseMarks[i]-pulseMarks[i-1]).toFixed(3)));
 const sorted=[...intervals].sort((a,b)=>a-b);
 const percentile=p=>sorted.length?sorted[Math.min(sorted.length-1,Math.floor((sorted.length-1)*p))]:null;
 const result={schema:"ig-manual-pulse-intervals.v1",capturedAt:new Date().toISOString(),method:"manual markPulse() calls synchronized by observer to each independently visible/defined pulse; performance.now() monotonic clock",sampleCount:pulseMarks.length,intervalCount:intervals.length,intervalUnit:"milliseconds",intervalsMs:intervals,minMs:sorted.length?sorted[0]:null,medianMs:percentile(.5),p95Ms:percentile(.95),maxMs:sorted.length?sorted[sorted.length-1]:null,warning:"No pulse source is inferred. Timing quality depends on observer reaction; do not call this automated event instrumentation or a measured 10 ms application timer."};
 console.log(result);pulseMarks=[];return result;
}


let logoutMarks=[],logoutSamplerActive=false,logoutOrigin=null;
function startLogoutHeartbeatSampler(){
 logoutMarks=[];logoutSamplerActive=true;logoutOrigin=null;
 console.info("Logout heartbeat sampler armed. Manually call markLogoutHeartbeat('pre_logout') before the ordinary user-initiated logout, markLogoutHeartbeat('logout_action') at the action, and markLogoutHeartbeat('post_logout') only for each independently visible heartbeat after logout. No logout is initiated by this helper.");
}
function markLogoutHeartbeat(phase){
 if(!logoutSamplerActive){console.warn("Start with startLogoutHeartbeatSampler()");return;}
 if(!["pre_logout","logout_action","post_logout"].includes(phase)){console.warn("Phase must be pre_logout, logout_action, or post_logout");return;}
 const t=performance.now();if(logoutOrigin===null)logoutOrigin=t;
 if(logoutMarks.length<10000)logoutMarks.push({phase,relativeMs:Number((t-logoutOrigin).toFixed(3))});
}
function stopLogoutHeartbeatSampler(){
 logoutSamplerActive=false;
 const post=logoutMarks.filter(x=>x.phase==="post_logout").map(x=>x.relativeMs);
 const intervals=post.slice(1).map((x,i)=>Number((x-post[i]).toFixed(3)));
 const sorted=[...intervals].sort((a,b)=>a-b),pct=p=>sorted.length?sorted[Math.min(sorted.length-1,Math.floor((sorted.length-1)*p))]:null;
 const result={schema:"ig-manual-logout-heartbeat-observation.v1",capturedAt:new Date().toISOString(),clock:"performance.now() monotonic; offsets from first manually marked observation",marks:logoutMarks,preLogoutCount:logoutMarks.filter(x=>x.phase==="pre_logout").length,logoutActionMarkerCount:logoutMarks.filter(x=>x.phase==="logout_action").length,postLogoutObservationCount:post.length,postLogoutIntervalsMs:intervals,minMs:sorted.length?sorted[0]:null,medianMs:pct(.5),p95Ms:pct(.95),maxMs:sorted.length?sorted[sorted.length-1]:null,warning:"Manual observer marks only. This does not prove a background heartbeat, its initiator, persistence after logout, or server receipt. No identifiers, values, cookies, tokens, or network bodies are collected."};
 console.log(result);logoutMarks=[];return result;
}
\nObject.defineProperty(window,"__metaBanzaiAudit",{value:Object.freeze({schemaCapture,provenanceCapture,gpcRunCapture,keyNameInventory,iframeSrcInventory,startPulseSampler,markPulse,stopPulseSampler,startLogoutHeartbeatSampler,markLogoutHeartbeat,stopLogoutHeartbeatSampler}),configurable:true});
console.info("Installed. Run __metaBanzaiAudit.schemaCapture(), .provenanceCapture(), or .gpcRunCapture(). New key/field-name inventory: .keyNameInventory(). Manual logout observation: .startLogoutHeartbeatSampler(), .markLogoutHeartbeat(phase), .stopLogoutHeartbeatSampler().");
})();