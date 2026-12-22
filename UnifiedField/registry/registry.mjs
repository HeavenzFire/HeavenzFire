const SCHEMA = "heavenzfire.unified-field.component-registry.v1";
const VALID_LAYERS = new Set(["ground","spine","body","hands","assembly"]);
const VALID_STATUSES = new Set(["measured-in-repo","briefed-not-collected","local-only-unprobed","awaiting-input"]);
const VALID_SEATS = new Set(["muse","gpt","gemini","qwen-local","deepseek","microsoft-copilot","monica","merlin","github-copilot","meta-ai","meta-facebook","perplexity"]);
const MUTUAL = ["adversary","consensus"];
const EXPECTED_IDS = ["ledger","security","control-plane","bridge","local-ai","memory-bridge","consensus","room","form","avatar","physics","webcam","voice","hud","persistence","adversary","verifier","integration","deployment","docs","thousand-agent-orchestrator","github-poller","record-integrity","sophia-room","cookieless","thousand-year","swarm","cumulative-work","time-dilation","lab-q1-robustness"];
const EXPECTED_ID_SET = new Set(EXPECTED_IDS);
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  return JSON.stringify(value);
}
function add(errors, code, message, component_id = null) { errors.push({ code, message, ...(component_id ? { component_id } : {}) }); }
export function validateRegistry(registry) {
  const errors = [], warnings = [];
  if (!registry || typeof registry !== "object" || Array.isArray(registry)) return { valid:false, errors:[{code:"SCHEMA_INVALID",message:"Registry must be an object."}], warnings:[], counts:{components:0,errors:1,warnings:0}, sinks:[], orphan_ids:[] };
  if (registry.schema !== SCHEMA) add(errors,"SCHEMA_INVALID","Unexpected or missing registry schema.");
  if (typeof registry.attribution !== "string" || !registry.attribution.trim()) add(errors,"SCHEMA_INVALID","Attribution is required.");
  if (!registry.baseline || registry.baseline.repository !== "HeavenzFire/HeavenzFire" || !/^[a-f0-9]{40}$/.test(registry.baseline.main_sha || "")) add(errors,"SCHEMA_INVALID","Repository baseline and 40-character main SHA are required.");
  if (!registry.verification_policy || !Array.isArray(registry.verification_policy.seats)) add(errors,"SCHEMA_INVALID","verification_policy.seats must be an array.");
  else {
    const declared = registry.verification_policy.seats;
    if (new Set(declared).size !== declared.length) add(errors,"SCHEMA_INVALID","Seat roster contains duplicate IDs.");
    for (const s of declared) if (!VALID_SEATS.has(s)) add(errors,"SCHEMA_INVALID","Unknown seat in roster: " + s);
  }
  if (!registry.verification_policy || typeof registry.verification_policy.three_seat_rule !== "string" || !registry.verification_policy.three_seat_rule.toLowerCase().includes("designed")) add(errors,"SCHEMA_INVALID","Three-seat rule must be explicitly recorded as designed policy.");
  const list = registry.components;
  if (!Array.isArray(list)) { add(errors,"SCHEMA_INVALID","components must be an array."); return finish(errors,warnings,0,[],[]); }
  const byId = new Map();
  for (const c of list) {
    if (!c || typeof c !== "object" || Array.isArray(c)) { add(errors,"SCHEMA_INVALID","Every component must be an object."); continue; }
    if (typeof c.id !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(c.id)) { add(errors,"SCHEMA_INVALID","Component id must be a lowercase kebab-case string."); continue; }
    if (!EXPECTED_ID_SET.has(c.id)) add(errors,"UNKNOWN_COMPONENT_ID","Unknown component id: " + c.id,c.id);
    if (byId.has(c.id)) add(errors,"DUPLICATE_ID","Duplicate component id: " + c.id,c.id); else byId.set(c.id,c);
    if (!VALID_LAYERS.has(c.layer)) add(errors,"SCHEMA_INVALID","Invalid layer for " + c.id,c.id);
    if (typeof c.interface !== "string" || !c.interface.trim()) add(errors,"SCHEMA_INVALID","interface summary is required for " + c.id,c.id);
    if (!VALID_SEATS.has(c.owner_seat)) add(errors,"SCHEMA_INVALID","Unknown owner seat for " + c.id,c.id);
    if (!VALID_SEATS.has(c.verifier_seat)) add(errors,"SCHEMA_INVALID","Unknown verifier seat for " + c.id,c.id);
    if (c.owner_seat === c.verifier_seat) add(errors,"SELF_VERIFICATION","Owner and verifier must be distinct for " + c.id,c.id);
    if (!VALID_STATUSES.has(c.status)) add(errors,"STATUS_INVALID","Unknown status for " + c.id,c.id);
    if (!Array.isArray(c.depends_on)) add(errors,"SCHEMA_INVALID","depends_on must be an array for " + c.id,c.id);
    else {
      if (new Set(c.depends_on).size !== c.depends_on.length) add(errors,"DUPLICATE_DEPENDENCY","Duplicate dependency for " + c.id,c.id);
      for (const dep of c.depends_on) if (dep === c.id) add(errors,"SELF_DEPENDENCY","Component cannot depend on itself: " + c.id,c.id);
    }
    if (c.status === "measured-in-repo" && (typeof c.evidence_path !== "string" || !c.evidence_path.trim() || c.evidence_path.startsWith("/") || c.evidence_path.includes(".."))) add(errors,"MEASURED_WITHOUT_EVIDENCE","measured-in-repo requires a safe repository-relative evidence_path: " + c.id,c.id);
    if (c.status !== "measured-in-repo" && c.evidence_path !== undefined) add(errors,"STATUS_EVIDENCE_MISMATCH","Only measured-in-repo records may carry evidence_path; use an honest status otherwise: " + c.id,c.id);
    if (c.status === "local-only-unprobed" && typeof c.interface !== "string") add(errors,"STATUS_INVALID","local-only-unprobed requires an interface note.");
  }
  for (const id of EXPECTED_IDS) if (!byId.has(id)) add(errors,"MISSING_COMPONENT_ID","Required component is missing: " + id,id);
  for (const c of list) if (c && typeof c.id === "string" && Array.isArray(c.depends_on)) for (const dep of c.depends_on) if (!byId.has(dep)) add(errors,"UNKNOWN_DEPENDENCY","Unknown dependency " + dep + " referenced by " + c.id,c.id);
  const integration = byId.get("integration");
  if (integration && Array.isArray(integration.depends_on)) for (const id of EXPECTED_IDS) if (id !== "integration" && id !== "deployment" && !integration.depends_on.includes(id)) add(errors,"INTEGRATION_DEPENDENCY_MISSING","Integration must declare dependency on bound component: " + id,"integration");
  const dependents = new Map([...byId.keys()].map(id=>[id,0]));
  for (const c of list) if (c && byId.has(c.id) && Array.isArray(c.depends_on)) for (const dep of c.depends_on) if (dependents.has(dep)) dependents.set(dep,dependents.get(dep)+1);
  const orphan_ids = [...byId.keys()].filter(id => dependents.get(id)===0 && (byId.get(id).depends_on||[]).length===0);
  for (const id of orphan_ids) add(errors,"ORPHAN_COMPONENT","Component has no dependencies and no dependents: " + id,id);
  const sinks = [...byId.keys()].filter(id => dependents.get(id)===0);
  if (sinks.length===0) add(errors,"NO_SINK","Dependency graph has no sink component.");
  const index = new Map(), low = new Map(), stack = [], onStack = new Set(), cycles = [];
  let next = 0;
  function visit(id) {
    index.set(id,next); low.set(id,next); next++; stack.push(id); onStack.add(id);
    for (const dep of (byId.get(id)?.depends_on||[])) {
      if (!byId.has(dep)) continue;
      if (!index.has(dep)) { visit(dep); low.set(id,Math.min(low.get(id),low.get(dep))); }
      else if (onStack.has(dep)) low.set(id,Math.min(low.get(id),index.get(dep)));
    }
    if (low.get(id)===index.get(id)) {
      const group=[]; let v;
      do { v=stack.pop(); onStack.delete(v); group.push(v); } while(v!==id);
      if (group.length>1 || (byId.get(id)?.depends_on||[]).includes(id)) cycles.push(group.sort());
    }
  }
  for (const id of byId.keys()) if (!index.has(id)) visit(id);
  const adversaryDeps = byId.get("adversary")?.depends_on;
  const consensusDeps = byId.get("consensus")?.depends_on;
  const mutualComponent = MUTUAL.every(id=>byId.has(id)) &&
    Array.isArray(adversaryDeps) && Array.isArray(consensusDeps) &&
    adversaryDeps.includes("consensus") && consensusDeps.includes("adversary");
  if (!mutualComponent) add(errors,"MUTUAL_PAIR_MISSING","Known adversary/consensus mutual-verifier pair must remain explicitly visible.");
  let mutualWarnings = 0;
  for (const group of cycles) {
    if (group.length===2 && MUTUAL.every(id=>group.includes(id)) && mutualComponent) {
      warnings.push({code:"MUTUAL_VERIFIER_PAIR",message:"Known unresolved cycle: adversary <-> consensus. Retain warning; independent third-seat attestation is designed but not yet implemented.",component_ids:group});
      mutualWarnings++;
    } else add(errors,"DEPENDENCY_CYCLE","Unexpected dependency cycle: " + group.join(" -> "),group.join(","));
  }
  if (mutualWarnings!==1) add(errors,"MUTUAL_WARNING_COUNT","Expected exactly one visible adversary/consensus mutual-verifier warning.");
  return finish(errors,warnings,list.length,sinks,orphan_ids);
}
function finish(errors,warnings,components,sinks,orphan_ids) {
  return {valid:errors.length===0,errors,warnings,counts:{components,errors:errors.length,warnings:warnings.length},sinks:sinks.slice().sort(),orphan_ids:orphan_ids.slice().sort()};
}
export function deterministicReport(registry) {
  const validation=validateRegistry(registry);
  const statuses={};
  for (const c of Array.isArray(registry?.components)?registry.components:[]) statuses[c.status]=(statuses[c.status]||0)+1;
  const layers={};
  for (const c of Array.isArray(registry?.components)?registry.components:[]) layers[c.layer]=(layers[c.layer]||0)+1;
  return {schema:registry?.schema??null,valid:validation.valid,counts:validation.counts,status_counts:Object.fromEntries(Object.entries(statuses).sort()),layer_counts:Object.fromEntries(Object.entries(layers).sort()),sinks:validation.sinks,orphan_ids:validation.orphan_ids,errors:validation.errors,warnings:validation.warnings};
}
export async function hashRegistry(registry) {
  const bytes=new TextEncoder().encode(canonical(registry));
  const subtle=globalThis.crypto?.subtle;
  if (!subtle) throw new Error("Web Crypto SHA-256 unavailable; use a supported browser or Node runtime.");
  const digest=await subtle.digest("SHA-256",bytes);
  return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
export async function buildRegistryReport(registry) {
  const report=deterministicReport(registry);
  return {...report,sha256:await hashRegistry(registry)};
}
