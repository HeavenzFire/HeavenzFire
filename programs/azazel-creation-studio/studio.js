'use strict';
(function(){
const core=window.AzazelCreationStudioCore;
const $=id=>document.getElementById(id);
const state={view:'front',layer:'skin',outfit:true,mirror:false,layout:'single',pose:'neutral',autonomous:false,timer:null};
const VIEWS=['front','side','back'];
function svg(view,layer,poseName,outfit){
 const pose=core.normalizePose(poseName),back=view==='back',side=view==='side';
 const skin=layer==='skin',muscle=layer==='muscle',bone=layer==='bone',breast=layer==='breast';
 const flip=state.mirror?'translate(420 0) scale(-1 1)':'';
 const poseTransform='rotate('+pose.arms+' 205 145) translate(0 '+(-pose.hip)+')';
 const hair='#17151d',skinTone='#d5a88f',ink='#3b2932';
 const torso=side?'M205 110 Q220 135 211 168 L218 205 Q216 238 211 260 L225 288 Q220 310 207 315 L194 288 Q201 260 194 235 L191 180 Q188 145 205 110Z':'M160 112 Q125 118 112 153 L125 195 Q130 220 139 248 L132 285 L147 302 L273 302 L288 285 L281 248 Q290 220 295 195 L308 153 Q295 118 260 112Z';
 const limbs=side?'M193 132 Q170 160 178 210 L185 278 L174 350 L187 350 L205 250 L208 180Z M220 132 Q242 160 236 210 L229 278 L240 350 L227 350 L211 250 L208 180Z':'M128 145 Q105 155 92 215 L78 278 L88 284 L116 225 L151 166Z M292 145 Q315 155 328 215 L342 278 L332 284 L304 225 L269 166Z M155 290 L148 390 L145 485 L160 485 L177 380 L190 300Z M265 290 L272 390 L275 485 L260 485 L243 380 L230 300Z';
 const body=side?'M205 70 Q180 85 188 110 Q175 130 190 150 L194 220 Q180 265 191 300 L185 385 Q182 430 175 480 L199 480 L212 390 L219 300 Q231 265 220 220 L222 150 Q239 130 222 110 Q230 85 205 70Z':torso;
 let overlay='';
 if(muscle)overlay='<g fill="#a34f58" opacity=".62"><path d="M145 145 Q175 125 202 150 L196 220 Q170 225 150 205Z"/><path d="M218 150 Q245 125 275 145 L270 205 Q245 225 224 220Z"/><path d="M150 230 Q205 210 270 230 L260 275 L160 275Z"/></g>';
 if(bone)overlay='<g fill="none" stroke="#f4e8ce" stroke-width="5" opacity=".95"><path d="M205 105 L205 292 M160 145 Q205 165 250 145 M165 158 Q205 180 245 158 M175 175 Q205 195 235 175 M205 292 L160 480 M205 292 L250 480"/></g>';
 if(breast)overlay='<g fill="#e8b6a7" stroke="#8b5960" stroke-width="2"><ellipse cx="173" cy="190" rx="24" ry="19"/><ellipse cx="237" cy="190" rx="24" ry="19"/><path d="M205 190 Q205 215 205 240" fill="none" stroke-dasharray="4 4"/></g><text x="205" y="330" text-anchor="middle" fill="#603b45" font-size="11">schematic educational overlay</text>';
 const clothing=outfit?'<g fill="#34343c" stroke="#77717d" stroke-width="2"><path d="M145 133 Q170 120 205 132 Q240 120 265 133 L270 216 Q238 228 205 220 Q172 228 140 216Z"/><path d="M145 290 L265 290 L258 330 L152 330Z"/></g>':'';
 const tattoo=back?'<path d="M270 145 Q290 165 278 200 Q265 218 280 235" fill="none" stroke="#46364a" stroke-width="7"/>':'<path d="M290 150 Q315 160 300 210 Q292 230 310 250" fill="none" stroke="#46364a" stroke-width="7"/>';
 return '<svg viewBox="0 0 420 520" role="img" aria-label="'+view+' view of one stylized adult body model"><g transform="'+flip+'"><g fill="'+skinTone+'" stroke="'+ink+'" stroke-width="2">'+limbs+'<path d="'+body+'"/><ellipse cx="205" cy="76" rx="25" ry="31"/></g><path d="M180 70 Q178 25 210 34 Q244 35 231 83 Q224 54 205 52 Q190 66 180 70Z" fill="'+hair+'"/><path d="M181 65 Q160 95 170 145 M229 65 Q252 95 241 145" stroke="'+hair+'" stroke-width="13" fill="none" stroke-linecap="round"/>'+tattoo+overlay+clothing+'<g fill="#6f4a70"><circle cx="195" cy="76" r="2.5"/><circle cx="215" cy="76" r="2.5"/></g></g></g><text x="210" y="510" text-anchor="middle" fill="#6a6270" font-size="12">'+view.toUpperCase()+' · SHARED BODY RIG</text></svg>';
}
function render(){
 const views=state.layout==='collage'?VIEWS.concat(['front']):[state.view];
 $('stage').innerHTML=views.map(v=>'<figure class="view-card">'+svg(v,state.layer,state.pose,state.outfit)+'<figcaption>'+v+'</figcaption></figure>').join('');
 $('stage').classList.toggle('collage',state.layout==='collage');
 $('mirror-status').textContent=state.mirror?'Mirror: on':'Mirror: off';
 $('pose-status').textContent='Pose: '+state.pose+(state.autonomous?' · autonomous cycle active':'');
}
function permitted(action,extra={}){return core.evaluateStudioAction({action,...extra}).decision===core.DECISION.ALLOW;}
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>{if(permitted('view.change')){state.view=b.dataset.view;state.layout='single';render();}}));
$('layer').addEventListener('change',e=>{if(core.LAYERS.includes(e.target.value)){state.layer=e.target.value;render();}});
$('outfit').addEventListener('change',e=>{state.outfit=e.target.checked;render();});
$('mirror').addEventListener('click',()=>{if(permitted('mirror.toggle')){state.mirror=!state.mirror;render();}});
$('layout').addEventListener('change',e=>{state.layout=e.target.value==='collage'?'collage':'single';render();});
$('pose').addEventListener('change',e=>{if(core.POSES[e.target.value]){state.pose=e.target.value;render();}});
$('autonomous').addEventListener('click',()=>{state.autonomous=!state.autonomous;if(state.timer)clearInterval(state.timer);state.timer=null;if(state.autonomous){let i=0;state.timer=setInterval(()=>{state.pose=['neutral','contrapposto','armsRaised','profile'][i++%4];render();},1800);}render();});
function download(name,type,content){if(!permitted('export.local',{userApproved:true}))return;const blob=new Blob([content],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('export-svg').addEventListener('click',()=>{const markup=$('stage').innerHTML;download('azazel-creation-studio.svg','image/svg+xml',markup);});
$('export-json').addEventListener('click',()=>download('azazel-studio-state.json','application/json',JSON.stringify({author:core.BODY.author,body:core.bodyMetadata(),state:{...state,timer:null}},null,2)));
render();
})();