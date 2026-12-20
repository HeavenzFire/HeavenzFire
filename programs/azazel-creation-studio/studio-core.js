'use strict';
(function(root,factory){const api=factory();if(typeof module!=='undefined'&&module.exports)module.exports=api;if(root)root.AzazelCreationStudioCore=api;})(typeof window!=='undefined'?window:null,function(){
const DECISION=Object.freeze({DENY:-1,ABSTAIN:0,ALLOW:1});
const BODY=Object.freeze({height:180,shoulder:42,waist:27,hip:40,head:18,author:'Zachary Dakota Hulse, a.k.a. HeavenzFire'});
const POSES=Object.freeze({neutral:{arms:0,hip:0,lean:0},contrapposto:{arms:8,hip:7,lean:2},armsRaised:{arms:-42,hip:0,lean:0},profile:{arms:0,hip:0,lean:0},rear:{arms:0,hip:0,lean:0}});
const LAYERS=Object.freeze(['skin','muscle','bone','breast']);
const ACTIONS=Object.freeze(['view.change','pose.change','layer.change','mirror.toggle','layout.change','export.local']);
function evaluateStudioAction(input){if(!input||typeof input!=='object'||Array.isArray(input))return{decision:-1,reason:'invalid_input'};if(input.network===true||input.telemetry===true||input.upload===true||input.payment===true)return{decision:-1,reason:'network_or_extractive_action_prohibited'};if(!ACTIONS.includes(input.action))return{decision:-1,reason:'action_not_allowlisted'};if(input.action==='export.local'&&input.userApproved!==true)return{decision:0,reason:'explicit_user_action_required'};if(input.verified===false)return{decision:0,reason:'verification_incomplete'};return{decision:1,reason:'local_action_allowlisted'};}
function normalizePose(name){const p=POSES[name]||POSES.neutral;return Object.freeze({arms:Math.max(-45,Math.min(60,p.arms)),hip:Math.max(-15,Math.min(15,p.hip)),lean:Math.max(-10,Math.min(10,p.lean))});}
function escapeXml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));}
function anatomy(view,layer){
 const back=view==='back',side=view==='side';
 const skin=back
 ? '<path id="torso-skin" d="M164 118 Q137 122 128 155 L138 207 Q146 235 160 270 L152 302 L258 302 L250 270 Q264 235 272 207 L282 155 Q273 122 246 118 Q228 128 205 130 Q182 128 164 118Z"/><path d="M170 157 Q188 143 205 151 Q222 143 240 157 L232 215 Q205 232 178 215Z" fill="#c58f7b" opacity=".34"/>'
 : side
 ? '<path id="torso-skin" d="M205 108 Q180 128 191 158 L197 214 Q190 250 199 280 L190 302 L220 302 L215 280 Q225 250 215 214 L220 158 Q232 128 205 108Z"/>'
 : '<path id="torso-skin" d="M164 118 Q135 124 126 157 L140 210 Q148 240 158 270 L150 302 L260 302 L252 270 Q262 240 270 210 L284 157 Q275 124 246 118 Q205 132 164 118Z"/>';
 const head='<ellipse cx="205" cy="76" rx="25" ry="31"/>';
 const arms=back
 ? '<path d="M130 143 Q108 155 94 213 L78 278 L91 284 L117 226 L153 166Z"/><path d="M280 143 Q302 155 316 213 L332 278 L319 284 L293 226 L257 166Z"/>'
 : '<path d="M130 143 Q108 155 94 213 L78 278 L91 284 L117 226 L153 166Z"/><path d="M280 143 Q302 155 316 213 L332 278 L319 284 L293 226 L257 166Z"/>';
 const legs='<path d="M158 290 L151 390 L145 485 L162 485 L180 380 L192 300Z"/><path d="M252 290 L259 390 L265 485 L248 485 L230 380 L218 300Z"/>';
 let detail='';
 if(layer==='muscle')detail='<g fill="#a34f58" opacity=".65"><path d="M151 145 Q178 128 201 151 L194 220 L153 207Z"/><path d="M209 151 Q232 128 259 145 L257 207 L216 220Z"/></g>';
 if(layer==='bone')detail='<g fill="none" stroke="#f4e8ce" stroke-width="5"><path d="M205 112V292 M160 151Q205 169 250 151 M166 169Q205 188 244 169 M174 188Q205 205 236 188 M205 292L160 480 M205 292L250 480"/></g>';
 if(layer==='breast')detail='<g fill="#e8b6a7" stroke="#8b5960" stroke-width="2"><ellipse cx="174" cy="190" rx="23" ry="18"/><ellipse cx="236" cy="190" rx="23" ry="18"/></g><text x="205" y="340" text-anchor="middle" fill="#603b45" font-size="11">Educational schematic · not diagnostic</text>';
 if(back)detail+='<g fill="none" stroke="#8b665d" stroke-width="3"><path d="M205 130V280 M170 165Q205 185 240 165 M177 205Q205 220 233 205"/></g>';
 if(back)detail+='<path d="M180 70Q177 25 210 34Q244 35 231 83Q224 54 205 52Q190 66 180 70Z" fill="#17151d"/><path d="M181 65Q160 95 170 145M229 65Q252 95 241 145" stroke="#17151d" stroke-width="13" fill="none"/>';
 else detail+='<path d="M180 70Q177 25 210 34Q244 35 231 83Q224 54 205 52Q190 66 180 70Z" fill="#17151d"/><path d="M181 65Q160 95 170 145M229 65Q252 95 241 145" stroke="#17151d" stroke-width="13" fill="none"/>';
 const clothes='<g id="outfit" fill="#34343c" stroke="#77717d" stroke-width="2"><path d="M145 137Q174 121 205 134Q236 121 265 137L270 216Q238 228 205 220Q172 228 140 216Z"/><path d="M150 290H260L255 330H155Z"/></g>';
 const skinGroup='<g id="skin" fill="#d5a88f" stroke="#3b2932" stroke-width="2">'+arms+legs+anatomy(view,'skin')+head+'</g>';
 let overlay=detail;
 if(layer==='skin')overlay='';
 return '<g id="body-rig">'+skinGroup+overlay+'</g>';
}
function renderSVGDocument(options={}){
 const view=['front','side','back'].includes(options.view)?options.view:'front';
 const layer=LAYERS.includes(options.layer)?options.layer:'skin';
 const pose=normalizePose(options.pose);
 const mirror=options.mirror===true;
 const outfit=options.outfit!==false;
 const transform='translate(0 '+(-pose.hip)+') rotate('+pose.lean+' 205 260)';
 const armsTransform='rotate('+pose.arms+' 205 145)';
 const body=anatomy(view,layer);
 const clothing='<g id="clothing" fill="#34343c" stroke="#77717d" stroke-width="2"><path d="M145 137Q174 121 205 134Q236 121 265 137L270 216Q238 228 205 220Q172 228 140 216Z"/><path d="M150 290H260L255 330H155Z"/></g>'; const bodyWithOutfit=outfit?body.slice(0,-4)+clothing+'</g>':body;
 const svg='<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 420 520" role="img" aria-label="'+view+' view of one stylized adult body model"><title>Azazel Creation Studio — '+view+' view</title><desc>Stylized educational character illustration. Attribution: '+BODY.author+'.</desc><style>svg{background:#f7f6f8}text{font-family:system-ui,sans-serif}</style><g id="pose-transform" transform="'+escapeXml(transform)+'"><g id="limb-pose-transform" transform="'+escapeXml(armsTransform)+'"><g'+(mirror?' transform="translate(420 0) scale(-1 1)"':'')+'>'+bodyWithOutfit+'</g></g></g><text x="210" y="510" text-anchor="middle" fill="#6a6270" font-size="12">'+view.toUpperCase()+' · SHARED BODY RIG</text></svg>';
 return svg;
}
function bodyMetadata(){return Object.freeze({...BODY,poses:Object.keys(POSES),layers:[...LAYERS]});}
const THREE_BODY_RIG=Object.freeze({root:['pelvis'],pelvis:['spine','leftHip','rightHip'],spine:['chest'],chest:['neck','leftShoulder','rightShoulder'],neck:['head'],head:[],leftShoulder:['leftElbow'],leftElbow:['leftWrist'],leftWrist:['leftHand'],rightShoulder:['rightElbow'],rightElbow:['rightWrist'],rightWrist:['rightHand'],leftHip:['leftKnee'],leftKnee:['leftAnkle'],leftAnkle:['leftFoot'],rightHip:['rightKnee'],rightKnee:['rightAnkle'],rightAnkle:['rightFoot']});
const THREE_ANATOMY_LAYERS=Object.freeze(['skin','muscle','bone','breast']);
const THREE_MOTION_ACTIONS=Object.freeze(['neutral','walk','wave','bow','reach','dance']);
function createThreeBodyState(){return {action:'neutral',phase:0,gaze:true,mirror:false,layers:{skin:{visible:true,opacity:1},muscle:{visible:false,opacity:.72},bone:{visible:false,opacity:.9},breast:{visible:false,opacity:.85}}};}
function setThreeBodyLayer(state,name,patch={}){if(!state||!THREE_ANATOMY_LAYERS.includes(name))throw new Error('Unknown anatomy layer');const old=state.layers[name];state.layers[name]={visible:typeof patch.visible==='boolean'?patch.visible:old.visible,opacity:Number.isFinite(patch.opacity)?Math.max(0,Math.min(1,patch.opacity)):old.opacity};return state;}
function setThreeBodyAction(state,action){if(!THREE_MOTION_ACTIONS.includes(action))throw new Error('Unknown motion action');state.action=action;state.phase=0;return state;}
function setThreeBodyGaze(state,enabled){state.gaze=Boolean(enabled);return state;}
function setThreeBodyMirror(state,enabled){state.mirror=Boolean(enabled);return state;}
return Object.freeze({DECISION,BODY,POSES,LAYERS,ACTIONS,evaluateStudioAction,normalizePose,bodyMetadata,renderSVGDocument,THREE_BODY_RIG,THREE_ANATOMY_LAYERS,THREE_MOTION_ACTIONS,createThreeBodyState,setThreeBodyLayer,setThreeBodyAction,setThreeBodyGaze,setThreeBodyMirror});
});