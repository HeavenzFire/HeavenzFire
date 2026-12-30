export const MODEL_PROFILES = Object.freeze({
  gemmaFast: Object.freeze({ id:"gemma3-4b-it-q4_k_m", model:"gemma3:4b-it-q4_K_M", contextTokens:4096, approximateWeightsMb:2560, kvCacheMb:768, runtimeMb:512, reserveMb:1024, lane:"FAST" }),
  qwenDeep: Object.freeze({ id:"qwen2.5-7b-instruct-q4_k_m", model:"qwen2.5:7b-instruct-q4_K_M", contextTokens:4096, approximateWeightsMb:4813, kvCacheMb:768, runtimeMb:512, reserveMb:1024, lane:"DEEP" }),
  qwenFallback: Object.freeze({ id:"qwen2.5-0.5b", model:"qwen2.5:0.5b", contextTokens:4096, approximateWeightsMb:600, kvCacheMb:384, runtimeMb:384, reserveMb:1024, lane:"FALLBACK" })
});
export const ROUTER_LIMITS = Object.freeze({ totalRamMb:8192, processRssCapMb:6144, maxResidentModels:1, similarityThreshold:0.85 });
const SAFEGUARDING = /\b(child|minor|survivor|patient|family case|abuse|self[- ]harm|suicid|safeguard|victim|medical record)\b/i;
const IRREVERSIBLE = /\b(delete|destroy|overwrite|publish|send|email|message|contact|purchase|pay|invoice|charge|merge|deploy|credential|secret|token|password|external)\b/i;
const DEEP = /\b(architect|architecture|debug|root cause|multi[- ]step|design|prove|proof|verify|verification|compare|evaluate|benchmark|security|consensus|distill)\b/i;
const FAST = /\b(summarize|summary|classify|extract|format|rewrite|shorten)\b/i;
export function classifyTask(prompt) {
  const text=String(prompt||"");
  if(SAFEGUARDING.test(text)) return {taskClass:"safeguarding",authority:"HUMAN_HANDOFF",consensusRequired:true,reason:"safeguarding_class_requires_human_review"};
  if(IRREVERSIBLE.test(text)) return {taskClass:"privileged_or_external",authority:"HUMAN_HANDOFF",consensusRequired:true,reason:"privileged_irreversible_or_external_action"};
  if(DEEP.test(text)) return {taskClass:"deep_reasoning",authority:"LOCAL_PREAUTHORIZED",consensusRequired:true,reason:"verification_or_high_complexity_task"};
  if(FAST.test(text)) return {taskClass:"fast_schema",authority:"LOCAL_PREAUTHORIZED",consensusRequired:false,reason:"bounded_fast_task"};
  return {taskClass:"general",authority:"LOCAL_PREAUTHORIZED",consensusRequired:false,reason:"default_local_task"};
}
export function requiredMemoryMb(profile) { return profile.approximateWeightsMb+profile.kvCacheMb+profile.runtimeMb+profile.reserveMb; }
export function planRoute(prompt,{availableRamMb=null,processRssMb=null,installedModels=null}={}) {
  const task=classifyTask(prompt);
  if(task.authority!=="LOCAL_PREAUTHORIZED") return {...task,status:"HUMAN_HANDOFF",model:null,availableRamMb};
  const profile=task.taskClass==="fast_schema"?MODEL_PROFILES.gemmaFast:task.taskClass==="deep_reasoning"?MODEL_PROFILES.qwenDeep:MODEL_PROFILES.qwenFallback;
  if(!Number.isFinite(availableRamMb)||!Number.isFinite(processRssMb)) return {...task,status:"MEMORY_GAP",model:null,requiredMemoryMb:requiredMemoryMb(profile),availableRamMb:Number.isFinite(availableRamMb)?availableRamMb:null,processRssMb:Number.isFinite(processRssMb)?processRssMb:null,reason:"measured_free_memory_or_process_rss_missing_no_model_load"};
  if(processRssMb>ROUTER_LIMITS.processRssCapMb) return {...task,status:"PROCESS_RSS_HOLD",model:null,requiredMemoryMb:requiredMemoryMb(profile),availableRamMb,processRssMb,reason:"process_rss_exceeds_6144_MiB_cap"};
  if(availableRamMb<requiredMemoryMb(profile)) {
    const fallback=MODEL_PROFILES.qwenFallback;
    if(profile!==fallback && availableRamMb>=requiredMemoryMb(fallback)) return {...task,status:"ROUTED_FALLBACK",model:fallback.model,profile:fallback.id,requiredMemoryMb:requiredMemoryMb(fallback),requestedProfile:profile.id,availableRamMb,processRssMb,exclusiveLoad:true,consensusRequired:task.consensusRequired};
    return {...task,status:"MEMORY_HOLD",model:null,profile:profile.id,requiredMemoryMb:requiredMemoryMb(profile),availableRamMb,processRssMb,reason:"insufficient_measured_free_memory_no_silent_model_load"};
  }
  if(Array.isArray(installedModels)&&!installedModels.includes(profile.model)) return {...task,status:"MODEL_NOT_CONFIRMED",model:null,profile:profile.id,requiredMemoryMb:requiredMemoryMb(profile),availableRamMb,reason:"model_inventory_not_confirmed_no_download"};
  return {...task,status:"ROUTED",model:profile.model,profile:profile.id,requiredMemoryMb:requiredMemoryMb(profile),availableRamMb,processRssMb,exclusiveLoad:true,consensusRequired:task.consensusRequired};
}
export function cosineSimilarity(a,b) {
  if(!Array.isArray(a)||!Array.isArray(b)||a.length===0||a.length!==b.length||!a.every(Number.isFinite)||!b.every(Number.isFinite)) return null;
  const dot=a.reduce((s,v,i)=>s+v*b[i],0),na=Math.sqrt(a.reduce((s,v)=>s+v*v,0)),nb=Math.sqrt(b.reduce((s,v)=>s+v*v,0));
  return na&&nb?dot/(na*nb):null;
}
export function evaluateTakeWheel(action={}) {
  const blocked=action.safeguarding===true||action.spend===true||action.secrets===true||action.externalSend===true||action.mainMerge===true||action.irreversible===true||action.confidenceBelowThreshold===true||action.inferenceGap===true||action.consensusDisagreement===true;
  const allowed=action.preauthorized===true&&action.local===true&&action.reversible===true&&!blocked;
  return {decision:allowed?"AUTONOMY_WITHIN_PREAUTHORIZATION":"HAND_BACK_TO_ZACH",allowed,reason:allowed?"preauthorized_local_reversible_no-spend_no-secret_no-egress":"human_authority_required_or_safety_gate",auditRequired:true};
}
