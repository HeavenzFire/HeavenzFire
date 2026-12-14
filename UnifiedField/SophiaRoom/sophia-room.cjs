'use strict';
const path=require('node:path');
const {appendEvidence,verifyLedger}=require('../FieldCore/evidence-ledger.cjs');
const {createAvatarBody}=require('../AvatarBody/avatar-body.cjs');
const {createAvatarRig}=require('./avatar-rig.cjs');
const {createSigilResolver}=require('./sigil-registry.cjs');
function createSophiaRoom(options={}){
 if(typeof options.ledgerPath!=='string'||!options.ledgerPath.trim())throw new TypeError('ledgerPath is required');
 const ledgerPath=path.resolve(options.ledgerPath),body=createAvatarBody(options.body||{}),rig=createAvatarRig(),clock=typeof options.now==='function'?options.now:()=>new Date().toISOString();
 const sigils=createSigilResolver({registryPath:options.sigilRegistryPath,assetRoot:options.sigilAssetRoot});
 const identitySigil=sigils.get(options.canonicalSigilId||'sophia');
 function record(kind,summary,details){const entry=appendEvidence(ledgerPath,{taskId:'sophia-room',kind,summary,actor:'sophia-room-runtime',observedAt:clock()});return{...entry,details};}
 function observe(input){const r=body.observe(input);if(r.ok)record('avatar.perception','Structured avatar perception accepted',{observationId:r.observation.id,sensorId:input.sensorId,modality:input.type});return r;}
 function move(input){const r=body.move(input);if(r.ok)record('avatar.motion','Bounded virtual avatar movement applied',{sequence:r.state.motion.sequence,pose:r.state.pose});return r;}
 function setPose(input){const r=rig.setPose(input);record('avatar.rig.pose','Validated rig pose applied',{jointCount:r.jointCount});return r;}
 function play(name,nowMs){const r=rig.play(name,nowMs);record('avatar.rig.animation','Deterministic animation started',{name,startedAt:nowMs});return r;}
 function snapshot(){return{schema:'heavenzfire.sophia-room.v1',identity:{canonicalId:identitySigil.id,displayName:identitySigil.name,registryId:sigils.registryId,asset:identitySigil.asset,provenance:identitySigil.provenance},body:body.getState(),rig:rig.getState(),ledger:verifyLedger(ledgerPath),physicalActuationEnabled:false};}
 return{snapshot,observe,move,setPose,play,sample:rig.sample,resolveSigil:sigils.get,readSigilSvg:sigils.readSvg,verify:()=>verifyLedger(ledgerPath),ledgerPath};
}
module.exports={createSophiaRoom};
