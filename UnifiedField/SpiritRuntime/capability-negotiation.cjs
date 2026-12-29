'use strict';
const VERSION=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
const TaskRequestV2Schema=Object.freeze({version:'2.0.0',required:['id','schemaVersion','requiredCapabilities'],additionalProperties:false});
const DotCapabilityV2Schema=Object.freeze({version:'2.0.0',required:['dotId','schemaVersion','capabilities'],additionalProperties:false});
function parseVersion(v){if(typeof v!=='string'||!VERSION.test(v))throw new TypeError('SEMVER_INVALID');const [major,minor,patch]=v.split(/[.-]/).slice(0,3).map(Number);return{major,minor,patch};}
function compatible(request,offer){const r=parseVersion(request),o=parseVersion(offer);return r.major===o.major&&(o.minor>r.minor||(o.minor===r.minor&&o.patch>=r.patch));}
class CapabilityNegotiator{
 constructor({localP95Ms=0,limitMs=50}={}){this.localP95Ms=localP95Ms;this.limitMs=limitMs;this.pending=new Map();}
 request({id,taskRequest,dotCapability}){if(!id||!taskRequest||!dotCapability)throw new TypeError('HANDSHAKE_INPUT_INVALID');if(!taskRequest.id||!Array.isArray(taskRequest.requiredCapabilities)||!taskRequest.requiredCapabilities.every(x=>typeof x==='string'&&x.length))throw new TypeError('TASK_REQUEST_V2_INVALID');if(typeof dotCapability.dotId!=='string'||!Array.isArray(dotCapability.capabilities)||!dotCapability.capabilities.every(x=>typeof x==='string'))throw new TypeError('DOT_CAPABILITY_V2_INVALID');parseVersion(taskRequest.schemaVersion);parseVersion(dotCapability.schemaVersion);if(this.localP95Ms>=this.limitMs)throw new Error('NEGOTIATION_LATENCY_GATE');const missing=taskRequest.requiredCapabilities.filter(c=>!dotCapability.capabilities.includes(c));if(missing.length)throw new Error('CAPABILITY_NOT_ADVERTISED');if(!compatible(taskRequest.schemaVersion,dotCapability.schemaVersion))throw new Error('SCHEMA_VERSION_INCOMPATIBLE');const offer={id,phase:'OFFER',dotId:dotCapability.dotId,schemaVersion:dotCapability.schemaVersion,capabilities:[...dotCapability.capabilities].sort(),accepted:true};this.pending.set(id,{taskRequest,dotCapability,offer});return offer;}
 commit(id){const p=this.pending.get(id);if(!p||p.offer.phase!=='OFFER')throw new Error('HANDSHAKE_NOT_OFFERED');p.offer={...p.offer,phase:'COMMIT',committed:true};this.pending.delete(id);return p.offer;}
 negotiate(input){this.request(input);return this.commit(input.id);}
}
module.exports={CapabilityNegotiator,TaskRequestV2Schema,DotCapabilityV2Schema,parseVersion,compatible};
