'use strict';
const { ROLES } = require('./sixteen-role-orchestrator.cjs');
const PLAN_STATE='PLANNED_NOT_DISPATCHED', ID_PATTERN=/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const cmp=(a,b)=>a<b?-1:a>b?1:0;
function validateRoles(roles){
 if(!Array.isArray(roles)||roles.length<1||roles.length>144)throw new TypeError('roles must contain 1..144 role definitions');
 const ids=new Set();
 for(const role of roles){
  if(!role||typeof role.id!=='string'||!ID_PATTERN.test(role.id))throw new TypeError('every role must have a valid id');
  if(role.title!==undefined&&(typeof role.title!=='string'||!role.title.trim()||role.title.length>128))throw new TypeError('role title must be non-empty text up to 128 characters');
  if(ids.has(role.id))throw new TypeError('duplicate role id: '+role.id);ids.add(role.id);
  if(!Array.isArray(role.dependsOn)||role.dependsOn.some(id=>typeof id!=='string'))throw new TypeError('role dependencies must be an array of role IDs');
 }
 const completed=new Set();
 for(const role of roles){
  for(const dep of role.dependsOn){if(!ids.has(dep))throw new TypeError('unknown dependency '+dep+' for '+role.id);if(!completed.has(dep))throw new TypeError('roles must be supplied in dependency order: '+role.id);}
  completed.add(role.id);
 }
 return roles;
}
function normalizeBackends(backends,allowRemote){
 if(!Array.isArray(backends))throw new TypeError('backends must be an array');
 const ids=new Set();
 return backends.filter(b=>{
  if(!b||typeof b.id!=='string'||!ID_PATTERN.test(b.id))throw new TypeError('backend has an invalid id');
  if(ids.has(b.id))throw new TypeError('duplicate backend id: '+b.id);ids.add(b.id);
  return b.state==='healthy'&&Array.isArray(b.capabilities)&&b.capabilities.includes('chat')&&(b.kind==='local'||(allowRemote&&b.kind==='remote'));
 }).map(b=>{
  if(!Number.isInteger(b.maxParallel)||b.maxParallel<1||b.maxParallel>64)throw new TypeError('backend maxParallel must be 1..64: '+b.id);
  if(typeof b.model!=='string'||!b.model.trim())throw new TypeError('backend model must be non-empty: '+b.id);
  const priority=b.priority===undefined?100:b.priority;
  if(!Number.isInteger(priority)||priority<0||priority>10000)throw new TypeError('backend priority must be 0..10000: '+b.id);
  return {id:b.id,kind:b.kind,model:b.model,maxParallel:b.maxParallel,priority};
 }).sort((a,b)=>a.priority-b.priority||cmp(a.id,b.id));
}
function compareLoad(a,b,loads){
 const left=loads.get(a.id)*b.maxParallel,right=loads.get(b.id)*a.maxParallel;
 if(left!==right)return left-right;if(a.kind!==b.kind)return a.kind==='local'?-1:1;
 return a.priority-b.priority||cmp(a.id,b.id);
}
function planDeterministicAgentFleet({roles=ROLES,backends,requestedParallelism=2,maxParallel=16,allowRemote=false}={}){
 validateRoles(roles);
 if(!Number.isInteger(requestedParallelism)||requestedParallelism<1||requestedParallelism>16)throw new TypeError('requestedParallelism must be 1..16');
 if(!Number.isInteger(maxParallel)||maxParallel<1||maxParallel>16)throw new TypeError('maxParallel must be 1..16');
 if(typeof allowRemote!=='boolean')throw new TypeError('allowRemote must be boolean');
 const eligible=normalizeBackends(backends,allowRemote),capacity=eligible.reduce((s,b)=>s+b.maxParallel,0);
 const effectiveParallelism=Math.min(requestedParallelism,maxParallel,roles.length,capacity),loads=new Map(eligible.map(b=>[b.id,0]));
 const assignments=roles.map(role=>{
  if(!eligible.length)return {roleId:role.id,title:role.title||role.id,dependsOn:[...role.dependsOn],state:'UNASSIGNED_NO_HEALTHY_BACKEND',backendId:null,model:null};
  const backend=[...eligible].sort((a,b)=>compareLoad(a,b,loads))[0];loads.set(backend.id,loads.get(backend.id)+1);
  return {roleId:role.id,title:role.title||role.id,dependsOn:[...role.dependsOn],state:PLAN_STATE,backendId:backend.id,model:backend.model};
 });
 return {schema:'heavenzfire.deterministic-agent-fleet-plan.v1',planState:PLAN_STATE,executionStarted:false,liveAgentProcesses:0,roleSlotCount:assignments.length,assignedRoleSlots:assignments.filter(x=>x.backendId).length,unassignedRoleSlots:assignments.filter(x=>!x.backendId).length,requestedParallelism,effectiveParallelism,backendCapacitySlots:capacity,remoteBackendsAllowed:allowRemote,backends:eligible.map(b=>({id:b.id,kind:b.kind,model:b.model,maxParallel:b.maxParallel,assignedRoleSlots:loads.get(b.id)})),assignments};
}
module.exports={PLAN_STATE,validateRoles,planDeterministicAgentFleet};
