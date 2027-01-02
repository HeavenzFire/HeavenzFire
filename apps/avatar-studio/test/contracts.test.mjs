import test from "node:test";
import assert from "node:assert/strict";
import {normalizePrompt,validateAssetName,validateAssetBytes,publicProviderState,publicIntegrationState} from "../src/contracts.mjs";
test("prompts are normalized and bounded",()=>{
 assert.equal(normalizePrompt("  stylized avatar  "),"stylized avatar");
 assert.throws(()=>normalizePrompt("  "),/prompt_required/);
 assert.throws(()=>normalizePrompt("x".repeat(801)),/prompt_too_long/);
});
test("asset names reject paths and unsupported extensions",()=>{
 assert.deepEqual(validateAssetName("avatar.glb"),{name:"avatar.glb",extension:"glb"});
 assert.throws(()=>validateAssetName("../secret.glb"),/filename_invalid/);
 assert.throws(()=>validateAssetName("avatar.exe"),/asset_format_unsupported/);
});
test("GLB and PNG headers are checked",()=>{
 const glb=Buffer.alloc(20);glb.set([0x67,0x6c,0x54,0x46],0);
 assert.equal(validateAssetBytes("glb",glb),true);
 assert.equal(validateAssetBytes("png",Buffer.from([137,80,78,71,13,10,26,10])),true);
 assert.throws(()=>validateAssetBytes("glb",Buffer.from("not a model")),/glb_header_invalid/);
});
test("provider status reveals configuration but never credentials",()=>{
 const rows=publicProviderState({MESHY_API_KEY:"test-secret",TRIPO_API_KEY:""});
 assert.equal(rows.find(x=>x.id==="meshy").status,"configured");
 assert.equal(rows.find(x=>x.id==="tripo").status,"key_required");
 assert.doesNotMatch(JSON.stringify(rows),/test-secret/);
});
test("desktop apps are not called installed without executable evidence",()=>{
 const env={BLENDER_EXE:"C:\\Blender\\blender.exe",KRITA_EXE:"C:\\Krita\\krita.exe"};
 const rows=publicIntegrationState(env,file=>file===env.BLENDER_EXE);
 assert.equal(rows.find(x=>x.id==="blender").status,"ready");
 assert.equal(rows.find(x=>x.id==="krita").status,"not_configured");
 assert.ok(rows.find(x=>x.id==="unreal").formats.includes("fbx"));
});
