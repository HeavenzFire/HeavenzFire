export const FORMAT_GROUPS = Object.freeze({
  interchange: Object.freeze(["glb", "gltf", "fbx", "usd", "usda", "usdc", "usdz", "obj"]),
  native: Object.freeze(["blend", "uproject", "unity-project"]),
  paint: Object.freeze(["png", "jpg", "jpeg", "webp", "tga", "tif", "tiff", "psd", "kra", "exr"])
});
export const ASSET_EXTENSIONS = new Set([...FORMAT_GROUPS.interchange, ...FORMAT_GROUPS.native, ...FORMAT_GROUPS.paint]);
export const INTEGRATIONS = Object.freeze([
  { id:"blender", name:"Blender", kind:"dcc", executableEnv:"BLENDER_EXE", projectEnv:"BLENDER_PROJECT", formats:["blend","glb","gltf","fbx","obj","usd","usdz"], role:"Model, sculpt, retopologize, rig, animate, render, and UV texture paint" },
  { id:"unreal", name:"Unreal Engine", kind:"realtime-engine", executableEnv:"UNREAL_EDITOR_EXE", projectEnv:"UNREAL_PROJECT", formats:["fbx","glb","gltf","usd","obj","png","tga","exr"], role:"Realtime scenes, lighting, animation, and cinematics" },
  { id:"unity", name:"Unity", kind:"realtime-engine", executableEnv:"UNITY_EDITOR_EXE", projectEnv:"UNITY_PROJECT", formats:["fbx","glb","gltf","obj","png","tga","psd"], role:"Interactive avatar apps, simulation, and deployment" },
  { id:"krita", name:"Krita", kind:"painting", executableEnv:"KRITA_EXE", projectEnv:"KRITA_PROJECT", formats:["png","jpg","jpeg","webp","tif","tiff","psd","kra"], role:"Concept painting, texture maps, decals, masks, and image editing" }
]);
export const PROVIDER_IDS = Object.freeze(["meshy","tripo"]);
export function normalizePrompt(value, maximum=800) {
  if(typeof value!=="string") throw new TypeError("prompt_must_be_text");
  const prompt=value.trim();
  if(!prompt) throw new TypeError("prompt_required");
  if(prompt.length>maximum) throw new RangeError("prompt_too_long");
  return prompt;
}
export function validateAssetName(value) {
  if(typeof value!=="string"||!value.trim()||value.length>180) throw new TypeError("filename_invalid");
  const name=value.trim();
  if(name!==name.split(/[\\/]/).pop()||name==="."||name===".."||/[\x00-\x1f]/.test(name)) throw new TypeError("filename_invalid");
  const match=name.toLowerCase().match(/\.([a-z0-9]{1,8})$/);
  if(!match||!ASSET_EXTENSIONS.has(match[1])) throw new TypeError("asset_format_unsupported");
  return {name,extension:match[1]};
}
export function validateAssetBytes(extension,bytes) {
  if(!(bytes instanceof Uint8Array)||bytes.byteLength===0) throw new TypeError("asset_empty");
  if(extension==="glb"&&(bytes.byteLength<20||bytes[0]!==0x67||bytes[1]!==0x6c||bytes[2]!==0x54||bytes[3]!==0x46)) throw new TypeError("glb_header_invalid");
  if(extension==="png"&&!(bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10)) throw new TypeError("png_header_invalid");
  if((extension==="jpg"||extension==="jpeg")&&!(bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff)) throw new TypeError("jpeg_header_invalid");
  return true;
}
export function publicIntegrationState(env,existsSync=()=>false) {
  return INTEGRATIONS.map(item=>{
    const executable=env[item.executableEnv],project=env[item.projectEnv];
    const executablePresent=typeof executable==="string"&&executable.length>0&&existsSync(executable);
    const projectPresent=!project||existsSync(project);
    return {id:item.id,name:item.name,kind:item.kind,role:item.role,formats:item.formats,status:executablePresent&&projectPresent?"ready":executablePresent?"needs_project":"not_configured",executableConfigured:executablePresent,projectConfigured:Boolean(project&&projectPresent)};
  });
}
export function publicProviderState(env) {
  return [
    {id:"meshy",name:"Meshy",configured:Boolean(env.MESHY_API_KEY),mode:"cloud",supports:["text-to-3d","textured-glb","fbx"]},
    {id:"tripo",name:"Tripo",configured:Boolean(env.TRIPO_API_KEY),mode:"cloud",supports:["text-to-3d","image-to-3d","rigging","animation","glb"]}
  ].map(({id,name,configured,mode,supports})=>({id,name,configured,status:configured?"configured":"key_required",mode,supports}));
}
