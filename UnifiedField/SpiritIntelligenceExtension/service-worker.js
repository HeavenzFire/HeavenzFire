import { planRoute, requiredMemoryMb, evaluateTakeWheel } from "./router.js";
import { decideConsensus } from "./consensus.js";
const DEFAULTS={mcpEndpoint:"http://127.0.0.1:18888/mcp",brainName:"dots-router",localModel:"qwen2.5:0.5b",hostedRotation:["gpt","gemini","grok"],hostedEnabled:false,killSwitch:false,processRssCapMb:6144};
const SAFE_TOOLS=new Set(["heavenzfire_status","list_files"]);
const LOCAL_TOOLS=new Set(["brain_infer","dots_infer","local_inference","ollama_chat","inference_route"]);
const HOSTED_TOOLS=new Set(["brain_infer","dots_infer","inference_route"]);
const UNLOAD_TOOLS=new Set(["unload_model","model_unload","ollama_unload"]);
let rpcId=0,sessionId=null,endpointBound=null,initializedEndpoint=null,sessionToken=null;
chrome.runtime.onInstalled.addListener(async()=>{const c=await chrome.storage.local.get(Object.keys(DEFAULTS));await chrome.storage.local.set(Object.fromEntries(Object.entries(DEFAULTS).filter(([k])=>c[k]===undefined)));await chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true});});
chrome.action.onClicked.addListener(async tab=>{if(tab?.windowId)await chrome.sidePanel.open({windowId:tab.windowId});});
chrome.runtime.onMessage.addListener((m,s,reply)=>{(async()=>{try{
if(m?.type==="connect-local")return reply(await connectLocal(m.endpoint,m.token));
if(m?.type==="disconnect-local")return reply(await disconnectLocal());
if(m?.type==="mcp-status")return reply(await discoverTools());
if(m?.type==="mcp-tool")return reply(await callSafeTool(m.name,m.args||{}));
if(m?.type==="brain")return reply(await infer(m.prompt,m.allowHosted===true));
if(m?.type==="kill"){await chrome.storage.local.set({killSwitch:!!m.enabled});return reply({ok:true,killSwitch:!!m.enabled});}
reply({ok:false,error:"unsupported_message"});
}catch(e){reply({ok:false,error:String(e?.message||e)});}})();return true;});
function endpointUrl(value){const u=new URL(value);if(u.protocol!=="http:"||!["127.0.0.1","localhost","[::1]"].includes(u.hostname)||u.port!=="18888")throw Error("MCP endpoint must be HTTP loopback port 18888");return u.toString();}
async function getToken(){if(sessionToken)return sessionToken;const s=await chrome.storage.session.get(["mcpBearerToken"]);sessionToken=s.mcpBearerToken||null;return sessionToken;}
async function post(endpoint,body){const token=await getToken();if(!token)throw Error("local_mcp_token_required");const headers={"content-type":"application/json","accept":"application/json, text/event-stream","authorization":"Bearer "+token};if(sessionId)headers["mcp-session-id"]=sessionId;const r=await fetch(endpoint,{method:"POST",headers,body:JSON.stringify(body),cache:"no-store",credentials:"omit"});if(!r.ok&&r.status!==202)throw Error("MCP_HTTP_"+r.status);const sid=r.headers.get("mcp-session-id");if(sid)sessionId=sid;const raw=await r.text();if(!raw)return{};const ct=r.headers.get("content-type")||"";let p;if(ct.includes("text/event-stream")){const line=raw.split(/\r?\n/).find(x=>x.startsWith("data:"));if(!line)throw Error("MCP_SSE_RESPONSE_MISSING_DATA");p=JSON.parse(line.slice(5).trim());}else p=JSON.parse(raw);if(p.error)throw Error(p.error.message||"MCP_RPC_ERROR");return p.result||{};}
async function endpoint(){const s=await chrome.storage.local.get(["mcpEndpoint"]);const e=endpointUrl(s.mcpEndpoint||DEFAULTS.mcpEndpoint);if(endpointBound!==e){endpointBound=e;initializedEndpoint=null;sessionId=null;}return e;}
async function rpc(method,params={}){const e=await endpoint();return post(e,{jsonrpc:"2.0",id:++rpcId,method,params});}
async function notify(method,params={}){return post(await endpoint(),{jsonrpc:"2.0",method,params});}
async function init(){const e=await endpoint();if(initializedEndpoint===e)return null;const result=await rpc("initialize",{protocolVersion:"2025-03-26",capabilities:{},clientInfo:{name:"HeavenzFire-Spirit-Intelligence",version:"0.3.0"}});if(!result||typeof result.protocolVersion!=="string"||!result.serverInfo||typeof result.serverInfo.name!=="string")throw Error("mcp_initialize_identity_missing");await notify("notifications/initialized",{});initializedEndpoint=e;return result;}
async function connectLocal(value,token){if(typeof token!=="string"||token.length<40)throw Error("bearer_token_must_be_at_least_40_characters");const e=endpointUrl(value||DEFAULTS.mcpEndpoint);sessionToken=token;endpointBound=null;initializedEndpoint=null;sessionId=null;await chrome.storage.local.set({mcpEndpoint:e});try{const handshake=await init();await chrome.storage.session.set({mcpBearerToken:token});const inventory=await discoverTools();return{ok:true,endpoint:e,serverInfo:handshake?.serverInfo||null,protocolVersion:handshake?.protocolVersion||null,tools:inventory.tools||[],deniedTools:inventory.deniedTools||[]};}catch(error){sessionToken=null;sessionId=null;initializedEndpoint=null;await chrome.storage.session.remove(["mcpBearerToken"]);throw error;}}
async function disconnectLocal(){sessionToken=null;sessionId=null;initializedEndpoint=null;endpointBound=null;await chrome.storage.session.remove(["mcpBearerToken"]);return{ok:true,connected:false};}
async function tools(){await init();const r=await rpc("tools/list",{});return Array.isArray(r.tools)?r.tools:[];}
async function discoverTools(){const s=await chrome.storage.local.get(["killSwitch","mcpEndpoint","brainName","localModel"]);if(s.killSwitch)return{ok:false,killed:true,error:"human_kill_switch_enabled"};if(!(await getToken()))return{ok:false,disconnected:true,error:"explicit_local_connection_required"};const all=await tools(),visible=all.filter(t=>SAFE_TOOLS.has(t.name)||LOCAL_TOOLS.has(t.name)||UNLOAD_TOOLS.has(t.name));return{ok:true,endpoint:s.mcpEndpoint||DEFAULTS.mcpEndpoint,brain:s.brainName||DEFAULTS.brainName,model:s.localModel||DEFAULTS.localModel,tools:visible.map(t=>({name:t.name,description:t.description||"",inputSchema:t.inputSchema||{}})),deniedTools:all.filter(t=>!SAFE_TOOLS.has(t.name)&&!LOCAL_TOOLS.has(t.name)&&!UNLOAD_TOOLS.has(t.name)).map(t=>t.name)};}
async function callSafeTool(name,args){const s=await chrome.storage.local.get(["killSwitch"]);if(s.killSwitch)throw Error("human_kill_switch_enabled");if(!SAFE_TOOLS.has(name))throw Error("tool_not_allowlisted");if(!(await tools()).some(t=>t.name===name))throw Error("tool_not_advertised_by_own_MCP");return rpc("tools/call",{name,arguments:args});}
function schemaField(tool,keys){const p=tool.inputSchema?.properties||{};return keys.find(k=>Object.prototype.hasOwnProperty.call(p,k));}
function argsForHosted(tool,prompt,provider){const p=tool.inputSchema?.properties||{},a={},pk=schemaField(tool,["prompt","input","text","query"]),rk=schemaField(tool,["provider","route","backend"]);if(!pk||!rk)throw Error("hosted_inference_schema_must_explicitly_accept_prompt_and_provider");a[pk]=prompt;a[rk]=provider;return a;}
function argsFor(tool,prompt,model,provider){const p=tool.inputSchema?.properties||{},a={},pk=schemaField(tool,["prompt","input","text","query"]),mk=schemaField(tool,["model","model_name"]),rk=schemaField(tool,["provider","route","backend"]);if(!pk||!mk)throw Error("inference_schema_must_explicitly_accept_prompt_and_model");a[pk]=prompt;a[mk]=model;if(provider!=="local"){if(!rk)throw Error("hosted_provider_routing_schema_missing");a[rk]=provider;}return a;}
function findNumeric(value,keys,depth=0){if(!value||typeof value!=="object"||depth>5)return null;for(const k of keys)if(Number.isFinite(value[k])&&value[k]>=0)return value[k];for(const v of Object.values(value)){const found=findNumeric(v,keys,depth+1);if(found!==null)return found;}return null;}
function resultText(result){const c=result?.content;if(Array.isArray(c)){const t=c.filter(x=>typeof x?.text==="string").map(x=>x.text).join("\n");if(t)return t;}if(typeof result?.text==="string")return result.text;return JSON.stringify(result);}
function resultEmbedding(result){return result?.structuredContent?.embedding||result?.embedding||null;}
async function memorySnapshot(statusTool){const raw=await rpc("tools/call",{name:statusTool.name,arguments:{}});const availableRamMb=findNumeric(raw,["availableRamMb","freeRamMb","freeMemoryMb","memoryAvailableMb"]);const processRssMb=findNumeric(raw,["processRssMb","rssMb","memoryRssMb"]);return{availableRamMb,processRssMb,raw};}
async function unloadModel(tool,model){const field=schemaField(tool,["model","model_name","name"]);if(!field)throw Error("unload_tool_schema_missing_model_field");return rpc("tools/call",{name:tool.name,arguments:{[field]:model}});}
async function hostedFallback(all,prompt,s){if(s.hostedEnabled!==true)return{ok:false,lane:"HOSTED_GAP",hosted:"GAP",error:"hosted_rotation_disabled"};const tool=all.find(t=>HOSTED_TOOLS.has(t.name));if(!tool)return{ok:false,lane:"HOSTED_GAP",hosted:"GAP",error:"no_own_MCP_hosted_rotation_tool"};const outcomes=[];for(const provider of(s.hostedRotation||DEFAULTS.hostedRotation)){if(!["gpt","gemini","grok"].includes(provider))continue;try{const result=await rpc("tools/call",{name:tool.name,arguments:argsForHosted(tool,prompt,provider)});return{ok:true,lane:"HOSTED_RESPONSE_UNVERIFIED",hosted:"MEASURED_RESPONSE",provider,providerIdentity:"GAP",tool:tool.name,result};}catch(e){outcomes.push({provider,error:String(e.message||e)});}}return{ok:false,lane:"HOSTED_GAP",hosted:"GAP",outcomes};}
async function infer(prompt,allowHosted){
 if(typeof prompt!=="string"||!prompt.trim()||prompt.length>12000)throw Error("prompt_invalid_or_too_large");
 const s=await chrome.storage.local.get(["killSwitch","brainName","hostedEnabled","hostedRotation"]);if(s.killSwitch)throw Error("human_kill_switch_enabled");
 const all=await tools(),statusTool=all.find(t=>t.name==="heavenzfire_status"),local=all.find(t=>LOCAL_TOOLS.has(t.name));
 if(!statusTool)return{ok:false,lane:"LOCAL_GAP",hosted:"GAP",error:"own_MCP_status_tool_missing",route:{status:"MEMORY_GAP"}};
 let memory;try{memory=await memorySnapshot(statusTool);}catch(e){return{ok:false,lane:"LOCAL_GAP",hosted:"GAP",error:"measured_memory_unavailable:"+String(e.message||e),route:{status:"MEMORY_GAP"}};}
 const route=planRoute(prompt,{availableRamMb:memory.availableRamMb,processRssMb:memory.processRssMb});
 if(route.status==="HUMAN_HANDOFF")return{ok:false,lane:"HUMAN_HANDOFF",hosted:"GAP",error:route.reason,route,takeWheel:evaluateTakeWheel({preauthorized:false,local:true,reversible:true,safeguarding:route.taskClass==="safeguarding",irreversible:route.taskClass==="privileged_or_external"})};
 if(route.status==="MEMORY_GAP"||route.status==="MEMORY_HOLD"||route.status==="PROCESS_RSS_HOLD")return{ok:false,lane:"LOCAL_GAP",hosted:"GAP",error:route.reason,route};
 if(!local)return{ok:false,lane:"LOCAL_GAP",hosted:"GAP",error:"no_named_local_inference_tool_advertised_by_own_MCP",route};
 let first;
 try{first=await rpc("tools/call",{name:local.name,arguments:argsFor(local,prompt,route.model,"local")});}
 catch(e){if(allowHosted&&s.hostedEnabled===true)return{...(await hostedFallback(all,prompt,s)),localError:String(e.message||e),route};return{ok:false,lane:"LOCAL_GAP",hosted:"GAP",error:String(e.message||e),route,hostedConsentRequired:true};}
 const firstText=resultText(first),firstModel=first?.structuredContent?.model||first?.model||null;
 const firstVote={agent:route.model,text:firstText,embedding:resultEmbedding(first)};
 if(!route.consensusRequired)return{ok:true,lane:"LOCAL_MODEL_UNVERIFIED",brain:s.brainName||DEFAULTS.brainName,requestedModel:route.model,activeModel:firstModel,modelIdentity:firstModel===route.model?"MATCH":"GAP",tool:local.name,result:first,route,consensus:{status:"NOT_REQUIRED"}};
 const unload=all.find(t=>UNLOAD_TOOLS.has(t.name));
 if(!unload)return{ok:true,lane:"LOCAL_DRAFT",brain:s.brainName||DEFAULTS.brainName,requestedModel:route.model,activeModel:firstModel,modelIdentity:"GAP",tool:local.name,result:first,route,consensus:{status:"DUAL_RUN_GAP",reason:"own_MCP_does_not_advertise_model_unload; one-model-at-a-time rule prevents second model load"}};
 try{
  await unloadModel(unload,route.model);
  const refreshed=await memorySnapshot(statusTool);
  const alternate=route.model.includes("qwen2.5:7b")?"gemma3:4b-it-q4_K_M":"qwen2.5:7b-instruct-q4_K_M";
  const altProfile=alternate.startsWith("gemma")?{approximateWeightsMb:2560,kvCacheMb:768,runtimeMb:512,reserveMb:1024}:{approximateWeightsMb:4813,kvCacheMb:768,runtimeMb:512,reserveMb:1024};
  if(refreshed.availableRamMb===null||refreshed.processRssMb===null||refreshed.processRssMb>6144||refreshed.availableRamMb<requiredMemoryMb(altProfile))return{ok:true,lane:"LOCAL_DRAFT",requestedModel:route.model,activeModel:firstModel,modelIdentity:"GAP",tool:local.name,result:first,route,consensus:{status:"DUAL_RUN_GAP",reason:"second model memory budget not measured or not available"}};
  const second=await rpc("tools/call",{name:local.name,arguments:argsFor(local,prompt,alternate,"local")});
  const secondModel=second?.structuredContent?.model||second?.model||null;
  const votes=[firstVote,{agent:alternate,text:resultText(second),embedding:resultEmbedding(second)}];
  const consensus=decideConsensus(votes,2,{similarityThreshold:0.85});
  return{ok:consensus.status==="CONSENSUS",lane:consensus.status==="CONSENSUS"?"LOCAL_CONSENSUS":"CONSENSUS_DISAGREEMENT",requestedModel:route.model,activeModel:firstModel,secondModel,modelIdentity:firstModel===route.model&&secondModel===alternate?"MATCH":"GAP",tool:local.name,result:first,secondResult:second,route,consensus,humanHandoff:consensus.status!=="CONSENSUS"};
 }catch(e){return{ok:true,lane:"LOCAL_DRAFT",requestedModel:route.model,activeModel:firstModel,modelIdentity:"GAP",tool:local.name,result:first,route,consensus:{status:"DUAL_RUN_GAP",reason:String(e.message||e)}};}
}
