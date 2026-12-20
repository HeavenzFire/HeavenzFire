'use strict';
(function(){
const core=window.AzazelCreationStudioCore,$=id=>document.getElementById(id);
const state={view:'front',layer:'skin',outfit:true,mirror:false,layout:'single',pose:'neutral',autonomous:false,timer:null};
const views=['front','side','back'];
let threeLaneReady=false;
function selectLane(lane){const is3d=lane==='3d';$('stage').hidden=is3d;$('three-lane').hidden=!is3d;$('view-controls').hidden=is3d;$('mirror').hidden=is3d;$('autonomous').hidden=is3d;$('layer').closest('div').hidden=is3d;$('pose').closest('div').hidden=is3d;$('layout').closest('div').hidden=is3d;$('outfit').closest('label').hidden=is3d;$('lane-2d').setAttribute('aria-pressed',String(!is3d));$('lane-3d').setAttribute('aria-pressed',String(is3d));if(is3d&&!threeLaneReady){window.AzazelThreeBody.mount({canvas:$('body3d'),controls:$('anatomy-controls'),status:$('three-status')});threeLaneReady=true;}}
function renderOne(view){return core.renderSVGDocument({view,layer:state.layer,pose:state.pose,outfit:state.outfit,mirror:state.mirror});}
function render(){const shown=state.layout==='collage'?views.concat(['front']):[state.view];$('stage').innerHTML=shown.map(v=>'<figure class="view-card">'+renderOne(v)+'<figcaption>'+v+'</figcaption></figure>').join('');$('stage').classList.toggle('collage',state.layout==='collage');$('mirror-status').textContent=state.mirror?'Mirror: on':'Mirror: off';$('pose-status').textContent='Pose: '+state.pose+(state.autonomous?' · autonomous cycle active':'');}
function permitted(action,extra={}){return core.evaluateStudioAction({action,...extra}).decision===core.DECISION.ALLOW;}
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>{if(permitted('view.change')){state.view=b.dataset.view;state.layout='single';render();}}));
$('layer').addEventListener('change',e=>{if(core.LAYERS.includes(e.target.value)){state.layer=e.target.value;render();}});
$('outfit').addEventListener('change',e=>{state.outfit=e.target.checked;render();});
$('mirror').addEventListener('click',()=>{if(permitted('mirror.toggle')){state.mirror=!state.mirror;render();}});
$('layout').addEventListener('change',e=>{state.layout=e.target.value==='collage'?'collage':'single';render();});
$('pose').addEventListener('change',e=>{if(core.POSES[e.target.value]){state.pose=e.target.value;render();}});
$('autonomous').addEventListener('click',()=>{state.autonomous=!state.autonomous;if(state.timer)clearInterval(state.timer);state.timer=null;if(state.autonomous){let i=0;state.timer=setInterval(()=>{state.pose=['neutral','contrapposto','armsRaised','profile'][i++%4];render();},1800);}render();});
function download(name,type,content){if(!permitted('export.local',{userApproved:true}))return;const blob=new Blob([content],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('export-svg').addEventListener('click',()=>download('azazel-creation-studio.svg','image/svg+xml;charset=utf-8',renderOne(state.view)));
$('export-json').addEventListener('click',()=>download('azazel-studio-state.json','application/json',JSON.stringify({author:core.BODY.author,body:core.bodyMetadata(),state:{...state,timer:null}},null,2)));
render();
$('lane-2d').addEventListener('click',()=>selectLane('2d'));$('lane-3d').addEventListener('click',()=>selectLane('3d'));
})();