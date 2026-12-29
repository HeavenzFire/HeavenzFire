'use strict';
const VERSION=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
function parseVersion(v){if(typeof v!=='string'||!VERSION.test(v))throw new TypeError('SEMVER_INVALID');const [major,minor,patch]=v.split(/[.-]/).slice(0,3).map(Number);return{major,minor,patch};}
function compatible(request,offer){const r=parseVersion(request),o=parseVersion(offer);return r.major===o.major&&(o.minor>r.minor||(o.minor===r.minor&&o.patch>=r.patch));}
class CapabilityNegotiator{
 constructor({localP95Ms=0,limitMs=50}={}){this.localP95Ms=localP95Ms;this.limitMs=limitMs;this.pending=new Map();}
 request({id,taskRequest,dotCapability}){if(!id||!taskRequest||!dotCapability)throw new TypeError('HANDSHAKE_INPUT_INVALID');parseVersion(taskRequest.schemaVersion);parseVersion(dotCapability.schemaVersion);if(this.localP95Ms>=this.limitMs)throw new Error('NEGOTIATION_LATENCY_GATE');if(!Array.isArray(taskRequest.requiredCapabilities)||!Array.isArray(dotCapability.capabilities))throw new TypeError('CAPABILITY_SCHEMA_INVALID');const missing=taskRequest.requiredCapabilities.filter(c=>!dotCapability.capabilities.includes(c));if(missing.length)throw new Error('CAPABILITY_NOT_ADVERTISED');if(!compatible(taskRequest.schemaVersion,dotCapability.schemaVersion))throw new Error('SCHEMA_VERSION_INCOMPATIBLE');const offer={id,phase:'OFFER',schemaVersion:dotCapability.schemaVersion,capabilities:[...dotCapability.capabilities].sort(),accepted:true};this.pending.set(id,{taskRequest,dotCapability,offer});return offer;}
 commit(id){const p=this.pending.get(id);if(!p||p.offer.phase!=='OFFER')throw new Error('HANDSHAKE_NOT_OFFERED');p.offer={...p.offer,phase:'COMMIT',committed:true};this.pending.delete(id);return p.offer;}
 negotiate(input){this.request(input);return this.commit(input.id);}
}
module.exports={CapabilityNegotiator,parseVersion,compatible};
