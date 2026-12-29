'use strict';
const EXPECTED_ROLE_COUNT = 16;
function validateRoleParity(manifestRoles, canonicalRoles) {
  if (!Array.isArray(manifestRoles) || !Array.isArray(canonicalRoles) || manifestRoles.length !== 16 || canonicalRoles.length !== 16) return { ok:false, code:'ROLE_COUNT_MISMATCH', expected:16 };
  const toMap = roles => new Map(roles.map(role => [role && role.id, role]));
  const manifest = toMap(manifestRoles), canonical = toMap(canonicalRoles);
  if (manifest.size !== 16 || canonical.size !== 16 || [...manifest.keys()].some(id => typeof id !== 'string' || !id)) return { ok:false, code:'ROLE_ID_DUPLICATE_OR_INVALID' };
  for (const [id, role] of canonical) {
    const candidate = manifest.get(id);
    if (!candidate) return { ok:false, code:'ROLE_MISSING', role:id };
    if (!Array.isArray(candidate.dependsOn) || !Array.isArray(role.dependsOn) || JSON.stringify([...candidate.dependsOn].sort()) !== JSON.stringify([...role.dependsOn].sort())) return { ok:false, code:'ROLE_DEPENDENCY_DRIFT', role:id };
  }
  for (const id of manifest.keys()) if (!canonical.has(id)) return { ok:false, code:'ROLE_UNEXPECTED', role:id };
  const visiting = new Set(), visited = new Set();
  function visit(id) {
    if (visiting.has(id)) return false;
    if (visited.has(id)) return true;
    visiting.add(id);
    for (const dep of manifest.get(id).dependsOn) if (!manifest.has(dep) || !visit(dep)) return false;
    visiting.delete(id); visited.add(id); return true;
  }
  for (const id of manifest.keys()) if (!visit(id)) return { ok:false, code:'ROLE_DAG_INVALID', role:id };
  return { ok:true, code:'ROLE_PARITY_VERIFIED', roles:manifest.size };
}
function safeEndpoint(provider) {
  try {
    const url = new URL(provider.endpoint);
    if (url.username || url.password || url.search || url.hash) return false;
    if (provider.mode === 'offline') return url.protocol === 'http:' && ['127.0.0.1','localhost','::1','[::1]'].includes(url.hostname.toLowerCase());
    return provider.mode === 'online' && url.protocol === 'https:';
  } catch { return false; }
}
function negotiateRoute({ task, providers, policy = {} }) {
  if (!task || typeof task !== 'object' || !Array.isArray(providers)) return { ok:false, code:'INVALID_NEGOTIATION_INPUT', candidates:[] };
  const onlineAllowed = policy.allowOnline === true && policy.humanApproved === true && task.sensitivity === 'public' && task.externalDataAllowed === true;
  const candidates = providers.filter(p => p && ['offline','online'].includes(p.mode) && (p.mode !== 'online' || onlineAllowed) && p.healthy === true && p.circuitOpen !== true && safeEndpoint(p) && Number.isFinite(p.latencyMs) && p.latencyMs >= 0 && Number.isFinite(p.active) && p.active >= 0 && Number.isFinite(p.capacity) && p.capacity > 0 && p.active < p.capacity);
  candidates.sort((a,b) => (a.mode === 'offline' ? 0 : 1) - (b.mode === 'offline' ? 0 : 1) || a.active/a.capacity - b.active/b.capacity || a.latencyMs-b.latencyMs || String(a.id).localeCompare(String(b.id)));
  if (!candidates.length) return { ok:false, code:'NO_ELIGIBLE_ROUTE', candidates:[] };
  return { ok:true, code:'ROUTE_NEGOTIATED', selected:candidates[0].id, mode:candidates[0].mode, orderedCandidates:candidates.map(p=>p.id), policy:'offline-first; online requires explicit approval and public-data clearance' };
}
function createCircuitBreaker({ failureThreshold=3, cooldownMs=30000, now=Date.now }={}) {
  if (!Number.isInteger(failureThreshold) || failureThreshold<1 || !Number.isFinite(cooldownMs) || cooldownMs<1 || typeof now!=='function') throw new TypeError('invalid_circuit_breaker_configuration');
  let failures=0, openedAt=0, probeInFlight=false, generation=0;
  const snapshot=()=>({ state:openedAt===0?'CLOSED':now()-openedAt>=cooldownMs?'HALF_OPEN':'OPEN', failures, openedAt:openedAt||null, probeInFlight });
  const currentGeneration = admitted => admitted === undefined ? generation : admitted;
  return Object.freeze({
    recordSuccess({probe=false,generation:admitted}={}) {
      if (currentGeneration(admitted)!==generation) return snapshot();
      if (probe) {
        if (!probeInFlight || openedAt===0) return snapshot();
        failures=0; openedAt=0; probeInFlight=false; generation++;
        return snapshot();
      }
      if (openedAt!==0) return snapshot();
      failures=0;
      return snapshot();
    },
    recordFailure({probe=false,generation:admitted}={}) {
      if (currentGeneration(admitted)!==generation) return snapshot();
      if (probe ? (!probeInFlight || openedAt===0) : openedAt!==0) return snapshot();
      failures++;
      if (failures>=failureThreshold) {
        openedAt=Math.max(1,now());
        probeInFlight=false;
        generation++;
      } else if (probe) {
        probeInFlight=false;
      }
      return snapshot();
    },
    acquire() {
      if (openedAt===0) return {allowed:true,probe:false,generation};
      if (now()-openedAt<cooldownMs || probeInFlight) return {allowed:false,probe:false,generation};
      probeInFlight=true;
      return {allowed:true,probe:true,generation};
    },
    snapshot
  });
}
async function executeWithFailover({ routes, invoke, isRetryable=e=>!!(e&&e.retryable), maxAttempts=2, sideEffecting=false, idempotencyKey }) {
  if (!Array.isArray(routes) || typeof invoke!=='function' || !Number.isInteger(maxAttempts) || maxAttempts<1 || maxAttempts>8 || typeof sideEffecting!=='boolean') throw new TypeError('invalid_failover_configuration');
  if (sideEffecting && maxAttempts>1 && (typeof idempotencyKey!=='string' || !idempotencyKey.trim())) return {ok:false,code:'IDEMPOTENCY_KEY_REQUIRED',attempts:[]};
  const attempts=[];
  const selectedRoutes=routes.slice(0,maxAttempts);
  for(let index=0;index<selectedRoutes.length;index++) {
    const route=selectedRoutes[index];
    try { const result=await invoke(route,{attempt:index+1,idempotencyKey:sideEffecting?idempotencyKey:undefined}); if(!result || result.ok!==true) throw Object.assign(new Error('route_returned_non_success'),{retryable:!!(result&&result.retryable)}); return {ok:true,route:route.id,result,attempts}; }
    catch(error) { attempts.push({route:route.id,error:String(error&&error.message||'route_failed').slice(0,160)}); if(!isRetryable(error))break; }
  }
  return {ok:false,code:'ALL_ROUTES_FAILED',attempts};
}
module.exports={EXPECTED_ROLE_COUNT,validateRoleParity,negotiateRoute,createCircuitBreaker,executeWithFailover};
