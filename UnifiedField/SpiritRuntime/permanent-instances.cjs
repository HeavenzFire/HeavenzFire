'use strict';
const fs=require('node:fs'),path=require('node:path');
const {sha256}=require('../NativeCore/canonical.cjs');
const {validatePermanentInstance}=require('./schemas.cjs');
class PermanentInstanceRegistry{
 constructor(filePath){this.filePath=filePath;this.instances=new Map();this.recover();}
 recover(){if(!fs.existsSync(this.filePath))return;const parsed=JSON.parse(fs.readFileSync(this.filePath,'utf8'));if(!Array.isArray(parsed))throw new Error('INVALID_INSTANCE_STORE');for(const item of parsed){validatePermanentInstance(item);if(sha256({id:item.id,serviceId:item.serviceId,name:item.name})!==item.identityHash)throw new Error('INSTANCE_IDENTITY_MISMATCH');if(sha256(item.stateSnapshot)!==item.snapshotHash)throw new Error('INSTANCE_SNAPSHOT_TAMPERED');this.instances.set(item.id,Object.freeze(item));}}
 persist(){const dir=path.dirname(this.filePath);fs.mkdirSync(dir,{recursive:true});const tmp=this.filePath+'.tmp';const body=JSON.stringify([...this.instances.values()].sort((a,b)=>a.id.localeCompare(b.id)));const fd=fs.openSync(tmp,'w',0o600);try{fs.writeFileSync(fd,body);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(tmp,this.filePath);}
 create({id,serviceId,name,stateSnapshot={}}){if(this.instances.has(id))throw new Error('INSTANCE_EXISTS');const item={id,serviceId,name,identityHash:sha256({id,serviceId,name}),snapshotHash:sha256(stateSnapshot),stateSnapshot,heartbeatUtc:new Date().toISOString(),revision:0};validatePermanentInstance(item);this.instances.set(id,Object.freeze(item));this.persist();return this.instances.get(id);}
 updateState(id,stateSnapshot){const old=this.get(id);if(!old)throw new Error('INSTANCE_NOT_FOUND');const item={...old,stateSnapshot,snapshotHash:sha256(stateSnapshot),heartbeatUtc:new Date().toISOString(),revision:old.revision+1};validatePermanentInstance(item);this.instances.set(id,Object.freeze(item));this.persist();return this.instances.get(id);}
 heartbeat(id,now=new Date().toISOString()){const old=this.get(id);if(!old)throw new Error('INSTANCE_NOT_FOUND');const item={...old,heartbeatUtc:now,revision:old.revision+1};validatePermanentInstance(item);this.instances.set(id,Object.freeze(item));this.persist();return this.instances.get(id);}
 get(id){return this.instances.get(id)||null;}
 resume(id){const item=this.get(id);if(!item)throw new Error('INSTANCE_NOT_FOUND');return {id:item.id,serviceId:item.serviceId,name:item.name,stateSnapshot:item.stateSnapshot,revision:item.revision};}
}
module.exports={PermanentInstanceRegistry};
