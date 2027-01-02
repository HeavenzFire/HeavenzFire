import {normalizePrompt,PROVIDER_IDS} from "./contracts.mjs";
const PROVIDERS={
  meshy:{keyEnv:"MESHY_API_KEY",base:"https://api.meshy.ai",createPath:"/openapi/v2/text-to-3d",modelEnv:"MESHY_MODEL",defaultModel:"meshy-7.5"},
  tripo:{keyEnv:"TRIPO_API_KEY",base:"https://openapi.tripo3d.com",createPath:"/v3/generation/text-to-model",modelEnv:"TRIPO_MODEL",defaultModel:"v3.5-20261108"}
};
function providerConfig(provider,env){
  if(!PROVIDER_IDS.includes(provider)) throw Object.assign(new Error("provider_unsupported"),{status:400});
  const config=PROVIDERS[provider],apiKey=env[config.keyEnv];
  if(!apiKey||typeof apiKey!=="string") throw Object.assign(new Error("provider_key_not_configured"),{status:409});
  return {...config,apiKey,model:env[config.modelEnv]||config.defaultModel};
}
async function requestJson(fetchImpl,url,options){
  const response=await fetchImpl(url,options),raw=await response.text(); let payload;
  try{payload=raw?JSON.parse(raw):{}}catch{throw Object.assign(new Error("provider_returned_invalid_json"),{status:502})}
  if(!response.ok){const message=typeof payload.message==="string"?payload.message.slice(0,180):"provider_request_failed";throw Object.assign(new Error("provider_http_"+response.status+": "+message),{status:response.status>=400&&response.status<500?400:502})}
  return payload;
}
export async function createTextTo3DTask(provider,promptValue,options={}){
  const env=options.env||process.env,fetchImpl=options.fetchImpl||fetch;
  const prompt=normalizePrompt(promptValue,provider==="meshy"?800:2000),config=providerConfig(provider,env);
  const body=provider==="meshy"
    ?{prompt,ai_model:config.model,should_texture:true,texture_model:env.MESHY_TEXTURE_MODEL||"meshy-7",enable_pbr:true,target_formats:["glb","fbx"],pose_mode:"a-pose"}
    :{prompt,model:config.model};
  const result=await requestJson(fetchImpl,config.base+config.createPath,{method:"POST",headers:{authorization:"Bearer "+config.apiKey,"content-type":"application/json"},body:JSON.stringify(body)});
  const taskId=provider==="meshy"?result.result:result.data?.task_id;
  if(typeof taskId!=="string"||!taskId||!/^[a-zA-Z0-9_-]{1,100}$/.test(taskId)) throw Object.assign(new Error("provider_task_id_missing_or_invalid"),{status:502});
  if(provider==="tripo"&&result.code!==0) throw Object.assign(new Error("tripo_task_rejected"),{status:502});
  return {provider,taskId,model:config.model,status:"submitted"};
}
function safeHttpsUrl(value){
  if(typeof value!=="string") return null;
  try{const url=new URL(value);return url.protocol==="https:"&&!url.username&&!url.password?url.toString():null}catch{return null}
}
export async function readTextTo3DTask(provider,taskId,options={}){
  const env=options.env||process.env,fetchImpl=options.fetchImpl||fetch;
  if(typeof taskId!=="string"||!/^[a-zA-Z0-9_-]{1,100}$/.test(taskId)) throw Object.assign(new Error("task_id_invalid"),{status:400});
  const config=providerConfig(provider,env);
  const route=provider==="meshy"?"/openapi/v2/tasks/"+encodeURIComponent(taskId):"/v3/tasks/"+encodeURIComponent(taskId);
  const payload=await requestJson(fetchImpl,config.base+route,{headers:{authorization:"Bearer "+config.apiKey}});
  const task=provider==="meshy"?payload:payload.data;
  if(!task||typeof task!=="object") throw Object.assign(new Error("provider_task_response_invalid"),{status:502});
  if(provider==="meshy"){
    const output=task.output||{};
    return {provider,taskId,status:String(task.status||"unknown").toLowerCase(),progress:Number.isFinite(task.progress)?task.progress:null,modelUrl:safeHttpsUrl(output.model_urls?.glb),fbxUrl:safeHttpsUrl(output.model_urls?.fbx),previewUrl:safeHttpsUrl(output.thumbnail_url),faceCount:Number.isInteger(output.face_count)?output.face_count:null,consumedCredits:Number.isFinite(task.consumed_credits)?task.consumed_credits:null};
  }
  const output=task.output||{};
  return {provider,taskId,status:String(task.status||"unknown").toLowerCase(),progress:Number.isFinite(task.progress)?task.progress:null,modelUrl:safeHttpsUrl(output.model_url),fbxUrl:safeHttpsUrl(output.model_urls?.fbx||output.fbx_url),previewUrl:safeHttpsUrl(output.rendered_image_url),faceCount:null};
}
