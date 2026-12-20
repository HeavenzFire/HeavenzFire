'use strict';
(function(root,factory){const api=factory();if(typeof module!=='undefined'&&module.exports)module.exports=api;if(root)root.AzazelCreationStudioCore=api;})(typeof window!=='undefined'?window:null,function(){
const DECISION=Object.freeze({DENY:-1,ABSTAIN:0,ALLOW:1});
const BODY=Object.freeze({height:180,shoulder:42,waist:27,hip:40,head:18,author:'Zachary Dakota Hulse, a.k.a. HeavenzFire',reference:'adult character turnaround; shared stylized body proportions'});
const POSES=Object.freeze({neutral:{yaw:0,arms:0,hip:0},contrapposto:{yaw:0,arms:8,hip:7},armsRaised:{yaw:0,arms:42,hip:0},profile:{yaw:90,arms:0,hip:0},rear:{yaw:180,arms:0,hip:0}});
const LAYERS=Object.freeze(['skin','muscle','bone','breast']);
const ACTIONS=Object.freeze(['view.change','pose.change','layer.change','mirror.toggle','layout.change','export.local']);
function evaluateStudioAction(input){
 if(!input||typeof input!=='object'||Array.isArray(input))return{decision:DECISION.DENY,reason:'invalid_input'};
 if(input.network===true||input.telemetry===true||input.upload===true||input.payment===true)return{decision:DECISION.DENY,reason:'network_or_extractive_action_prohibited'};
 if(!ACTIONS.includes(input.action))return{decision:DECISION.DENY,reason:'action_not_allowlisted'};
 if(input.action==='export.local'&&input.userApproved!==true)return{decision:DECISION.ABSTAIN,reason:'explicit_user_action_required'};
 if(input.verified===false)return{decision:DECISION.ABSTAIN,reason:'verification_incomplete'};
 return{decision:DECISION.ALLOW,reason:'local_action_allowlisted'};
}
function clamp(n,min,max){return Math.max(min,Math.min(max,n));}
function normalizePose(pose){const p=pose&&POSES[pose]?POSES[pose]:POSES.neutral;return Object.freeze({yaw:clamp(p.yaw,-180,180),arms:clamp(p.arms,-45,60),hip:clamp(p.hip,-15,15)});}
function bodyMetadata(){return Object.freeze({...BODY,poses:Object.keys(POSES),layers:[...LAYERS]});}
return Object.freeze({DECISION,BODY,POSES,LAYERS,ACTIONS,evaluateStudioAction,normalizePose,bodyMetadata});
});