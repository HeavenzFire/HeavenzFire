const $=id=>document.getElementById(id);
const state={assets:[],providers:[],task:null,plan:null,painting:false,last:null};
let editor=null;
const toast=s=>{const e=$("toast");e.textContent=s;e.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>e.classList.remove("show"),2500)};
async function api(url,options={}){const r=await fetch(url,{cache:"no-store",...options}),d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"Request failed: "+r.status);return d}
function b64(buffer){const u=new Uint8Array(buffer);let s="";for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)}
function size(n){return n<1024?n+" B":n<1048576?(n/1024).toFixed(1)+" KB":(n/1048576).toFixed(1)+" MB"}
async function selectAsset(a){$("digest").textContent="SHA-256 "+a.sha256.slice(0,16)+"…";if(a.extension==="glb"){if(!editor)throw Error("The 3D editor is not ready yet.");await editor.loadGlb(a.fileUrl,a.name)}else{$("scene-status").textContent=a.name+" · stored; browser editor preview supports GLB. Open this file in its native desktop tool."}}
function renderAssets(){const host=$("asset-list");host.replaceChildren();$("asset-count").textContent=state.assets.length;if(!state.assets.length){host.textContent="Your project assets will appear here.";return}for(const a of state.assets){const b=document.createElement("button");b.className="asset";b.type="button";const icon=document.createElement("b");icon.className="asset-icon";icon.textContent=a.extension.toUpperCase();const text=document.createElement("span"),name=document.createElement("b"),meta=document.createElement("small");name.textContent=a.name;meta.textContent=size(a.bytes)+" · "+new Date(a.createdAt).toLocaleDateString();text.append(name,meta);b.append(icon,text);b.addEventListener("click",()=>selectAsset(a).catch(error=>toast(error.message)));host.append(b)}}
async function refreshAssets(){state.assets=(await api("/api/assets")).assets||[];renderAssets()}
async function importFile(file){if(!file)return;if(file.size>48*1024*1024)throw Error("Maximum import size is 48 MB");const d=await api("/api/assets",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:file.name,contentBase64:b64(await file.arrayBuffer())})});await refreshAssets();selectAsset(d.asset);toast("Imported "+d.asset.name)}
$("asset-input").addEventListener("change",async e=>{try{await importFile(e.target.files?.[0])}catch(x){toast(x.message)}e.target.value=""});
$("asset-drop").addEventListener("dragover",e=>{e.preventDefault();$("asset-drop").classList.add("drag")});$("asset-drop").addEventListener("dragleave",()=>$("asset-drop").classList.remove("drag"));$("asset-drop").addEventListener("drop",async e=>{e.preventDefault();$("asset-drop").classList.remove("drag");try{await importFile(e.dataTransfer.files?.[0])}catch(x){toast(x.message)}});
document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x===b));document.querySelectorAll(".panel").forEach(x=>x.classList.toggle("active",x.id===b.dataset.tab));$("stage-title").textContent={viewport:"3D viewport",paint:"2D paint",pipeline:"Engine pipeline"}[b.dataset.tab]}));
async function health(){const d=await api("/api/health");state.integrations=d.integrations||[];$("service").textContent="Local studio ready";for(const a of d.integrations||[]){const e=$("state-"+a.id),b=document.querySelector('[data-launch="'+a.id+'"]');e.textContent=a.executableConfigured?(a.status==="ready"?"Installed · configured":"Executable ready"):"Not configured · set "+a.id.toUpperCase()+"_EXE";b.disabled=!a.executableConfigured}const authoring=$("build-avatar");if(authoring){authoring.disabled=!d.blenderAuthoring?.configured;$("blender-build-state").textContent=d.blenderAuthoring?.configured?"Verified Blender executable · native authoring available":"Set BLENDER_EXE to the installed blender.exe";}state.providers=d.providers||[];providerStatus();$("agent-status").textContent="Model "+d.agenticDirector.model+" at "+d.agenticDirector.gateway+" · gateway has not been probed";$("agent-state").textContent="GATEWAY UNPROBED"}
function providerStatus(){const p=state.providers.find(x=>x.id===$("provider").value);$("provider-status").textContent=p?.configured?p.name+" key configured · generation enabled":($("provider").value==="meshy"?"Meshy":"Tripo")+" key required on server"}
$("provider").addEventListener("change",providerStatus);
$("generate").addEventListener("click",async()=>{const p=$("provider").value,prompt=$("prompt").value.trim();if(!prompt)return toast("Enter a 3D prompt");if(!state.providers.find(x=>x.id===p)?.configured)return toast("Configure the provider key on the local server first");const b=$("generate");b.disabled=true;try{const d=await api("/api/3d/jobs",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({provider:p,prompt})});state.task=d;$("job").hidden=false;$("job-id").textContent=d.taskId;$("job-status").textContent="Submitted · status not yet checked";$("job-link").hidden=true;toast("Task submitted to "+p)}catch(e){$("job-error").textContent=e.message}finally{b.disabled=false}});
$("check-job").addEventListener("click",async()=>{if(!state.task)return;const b=$("check-job");b.disabled=true;try{const d=await api("/api/3d/jobs/"+state.task.provider+"/"+encodeURIComponent(state.task.taskId));$("job-status").textContent="Status: "+d.status+(d.progress==null?"":" · "+d.progress+"%");if(d.modelUrl){$("job-link").href=d.modelUrl;$("job-link").hidden=false;$("job-link").textContent="Open generated GLB"}if(d.consumedCredits!=null)$("job-status").textContent+=" · "+d.consumedCredits+" credits"}catch(e){$("job-error").textContent=e.message}finally{b.disabled=false}});
document.querySelectorAll("[data-launch]").forEach(b=>b.addEventListener("click",async()=>{b.disabled=true;try{await api("/api/launch",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({integration:b.dataset.launch})});toast("Launch requested: "+b.dataset.launch)}catch(e){toast(e.message)}finally{b.disabled=false}}));
$("build-avatar").addEventListener("click",async()=>{
 const button=$("build-avatar");button.disabled=true;button.textContent="Building rigged avatar in Blender…";
 $("blender-build-state").textContent="Blender worker running; waiting for the process exit event.";
 try{
  const result=await api("/api/blender/blockout",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({displayName:$("blender-avatar-name").value})});
  await refreshAssets();
  const glb=result.assets.find(asset=>asset.extension==="glb");if(glb)await selectAsset(glb);
  $("blender-build-state").textContent="Built with Blender "+result.blenderVersion+" · "+result.jointCount+" joints · "+result.animations.join(", ");
  toast("Rigged avatar saved: "+result.assets.map(x=>x.extension.toUpperCase()).join(" + "));
 }catch(error){$("blender-build-state").textContent=error.message;toast(error.message)}
 finally{button.disabled=!state.integrations.find(x=>x.id==="blender")?.executableConfigured;button.textContent="Build rigged avatar · BLEND + GLB + FBX"}
});
$("plan").addEventListener("click",async()=>{const brief=$("brief").value.trim();if(!brief)return toast("Describe what the agent should do");const b=$("plan");b.disabled=true;b.textContent="Planning…";$("plan-panel").hidden=true;try{const d=await api("/api/agent/plan",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({brief,scene:editor?.getState()||null})});state.plan=d.plan;$("plan-model").textContent=d.plan.model;$("plan-summary").textContent=d.plan.summary;const list=$("steps");list.replaceChildren();for(const s of d.plan.steps){const li=document.createElement("li"),strong=document.createElement("strong"),reason=document.createElement("span"),inputs=document.createElement("code");strong.textContent=s.tool;reason.textContent=s.reason;inputs.textContent=JSON.stringify(s.inputs);li.append(strong,document.createTextNode(" — "+reason.textContent),inputs);list.append(li)}$("plan-panel").hidden=false;$("agent-state").textContent="LOCAL MODEL RESPONDED";$("agent-status").textContent="Plan is ready; no action has run. Review the steps before execution."}catch(e){$("agent-state").textContent="GATEWAY UNAVAILABLE";$("agent-status").textContent=e.message}finally{b.disabled=false;b.textContent="Ask local agent to plan"}});
$("execute").addEventListener("click",async()=>{if(!state.plan)return;const b=$("execute");b.disabled=true;b.textContent="Executing approved plan…";try{const d=await api("/api/agent/execute",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({approved:true,allowCloudCredits:$("cloud-approval").checked,steps:state.plan.steps})});$("execution-result").textContent=d.results.map(x=>x.tool+": "+JSON.stringify(x.result)).join("\n");toast("Approved plan execution returned")}catch(e){$("execution-result").textContent=e.message}finally{b.disabled=false;b.textContent="Approve plan and execute"}});
const canvas=$("canvas"),ctx=canvas.getContext("2d");ctx.fillStyle="#f1eee8";ctx.fillRect(0,0,canvas.width,canvas.height);
function point(e){const r=canvas.getBoundingClientRect();return{x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height}}
canvas.addEventListener("pointerdown",e=>{state.painting=true;state.last=point(e);canvas.setPointerCapture(e.pointerId);ctx.beginPath();ctx.arc(state.last.x,state.last.y,Number($("size").value)/2,0,Math.PI*2);ctx.fillStyle=$("color").value;ctx.fill()});
canvas.addEventListener("pointermove",e=>{if(!state.painting)return;const p=point(e);ctx.beginPath();ctx.moveTo(state.last.x,state.last.y);ctx.lineTo(p.x,p.y);ctx.lineWidth=Number($("size").value);ctx.lineCap="round";ctx.strokeStyle=$("color").value;ctx.stroke();state.last=p});
const end=()=>{state.painting=false;state.last=null};canvas.addEventListener("pointerup",end);canvas.addEventListener("pointercancel",end);canvas.addEventListener("lostpointercapture",end);
$("clear").addEventListener("click",()=>{ctx.clearRect(0,0,canvas.width,canvas.height);ctx.fillStyle="#f1eee8";ctx.fillRect(0,0,canvas.width,canvas.height)});
$("base").addEventListener("change",e=>{const file=e.target.files?.[0];if(!file)return;const img=new Image();img.onload=()=>{ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);URL.revokeObjectURL(img.src);toast("Base texture loaded")};img.src=URL.createObjectURL(file);e.target.value=""});
$("save-paint").addEventListener("click",async()=>{const b=$("save-paint");b.disabled=true;try{const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));if(!blob)throw Error("PNG export failed");const stamp=new Date().toISOString().replace(/[:.]/g,"-");const d=await api("/api/assets",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:"avatar-texture-"+stamp+".png",contentBase64:b64(await blob.arrayBuffer())})});await refreshAssets();toast("Texture saved · "+d.asset.sha256.slice(0,12))}catch(e){toast(e.message)}finally{b.disabled=false}});
async function initializeEditor(){
  const {createAvatarEditor}=await import("./editor.js");
  editor=createAvatarEditor({
    canvas:$("three-canvas"),
    ui:{
      "add-box":$("add-box"),"add-sphere":$("add-sphere"),"add-cylinder":$("add-cylinder"),
      "transform-mode":$("transform-mode"),"show-skeleton":$("show-skeleton"),"bone-select":$("bone-select"),
      "export-glb":$("export-glb"),"scene-objects":$("scene-objects"),"object-name":$("object-name"),
      "transform-x":$("transform-x"),"transform-y":$("transform-y"),"transform-z":$("transform-z"),
      "transform-rx":$("transform-rx"),"transform-ry":$("transform-ry"),"transform-rz":$("transform-rz"),
      "transform-sx":$("transform-sx"),"transform-sy":$("transform-sy"),"transform-sz":$("transform-sz"),
      "material-color":$("material-color"),"material-roughness":$("material-roughness"),"material-metalness":$("material-metalness")
    },
    onStatus:message=>{$("scene-status").textContent=message},
    onExport:async buffer=>{
      if(buffer.byteLength>48*1024*1024)throw Error("Exported GLB exceeds the 48 MB local asset limit.");
      const stamp=new Date().toISOString().replace(/[:.]/g,"-");
      const name="avatar-scene-"+stamp+".glb";
      const data=await api("/api/assets",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,contentBase64:b64(buffer)})});
      await refreshAssets();
      $("digest").textContent="Saved SHA-256 "+data.asset.sha256.slice(0,16)+"…";
      toast("Saved "+data.asset.name+" to the local asset vault.");
    }
  });
  $("scene-status").textContent="3D editor ready · Three.js r"+editor.getState().threeRevision;
}
initializeEditor()
  .then(()=>Promise.all([health(),refreshAssets()]))
  .catch(error=>{$("scene-status").textContent="3D editor unavailable: "+error.message;$("service").textContent="Studio online · editor unavailable";Promise.all([health(),refreshAssets()]).catch(failure=>toast(failure.message));});

