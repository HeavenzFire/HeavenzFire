'use strict';
const {sha256}=require('../NativeCore/canonical.cjs');
class IntegrationRegistry{
 constructor(o={}){this.integrations=new Map();this.audit=o.audit||(()=>{});this.killSwitch=false;this.memory=o.memory||null;}
 register({id,probe,enabled=true}){if(typeof id!=='string'||!id||typeof probe!=='function')throw new TypeError('INTEGRATION_INVALID');this.integrations.set(id,{id,probe,enabled,health:'degraded',checkedAt:null});return id;}
 async check(id,now=new Date().toISOString()){const x=this.integrations.get(id);if(!x)throw new Error('INTEGRATION_NOT_FOUND');if(!x.enabled){x.health='down';x.checkedAt=now;return x.health;}try{const v=await x.probe();x.health=v===true||v==='healthy'?'healthy':'degraded';}catch{x.health='down';}x.checkedAt=now;return x.health;}
 async checkAll(now){const out={};for(const id of [...this.integrations.keys()].sort())out[id]=await this.check(id,now);return out;}
 async executeSpecialist({registry,request,handler}){const start=process.hrtime.bigint();const auth=this.killSwitch?{allowed:false,reason:'SWARM_HALTED'}:registry.authorize(request);let outcome=auth.allowed?'PREPARED':'DENIED';try{if(!auth.allowed)throw new Error(auth.reason);if(typeof handler!=='function')throw new TypeError('SPECIALIST_HANDLER_REQUIRED');const result=await handler();outcome='SUCCESS';return result;}catch(e){outcome=auth.allowed?'FAILED':'DENIED';throw e;}finally{const body={contractId:request.contractId,action:request.action,permission:request.permission,outcome,reason:auth.reason,elapsedMs:Number(process.hrtime.bigint()-start)/1e6,timestampUtc:new Date().toISOString()};const receipt={...body,receiptHash:sha256(body)};this.audit(receipt);if(this.memory)this.memory.appendEvent({type:'specialist-action',...receipt});}}
 halt(reason='operator-kill-switch'){const start=process.hrtime.bigint();this.killSwitch=true;const body={type:'kill-switch',reason,timestampUtc:new Date().toISOString(),elapsedMs:Number(process.hrtime.bigint()-start)/1e6};this.audit({...body,receiptHash:sha256(body)});return{halted:true,elapsedMs:body.elapsedMs};}
 resume(){this.killSwitch=false;return{halted:false};}
 rollback(){if(!this.memory)throw new Error('MIRROR_MEMORY_UNAVAILABLE');return this.memory.rollbackToCheckpoint();}
 health(){return Object.fromEntries([...this.integrations].map(([id,x])=>[id,{health:x.health,enabled:x.enabled,checkedAt:x.checkedAt}]));}
}
module.exports={IntegrationRegistry};
