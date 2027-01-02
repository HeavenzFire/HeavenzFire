import test from "node:test";
import assert from "node:assert/strict";
import {createTextTo3DTask,readTextTo3DTask} from "../src/providers.mjs";
test("Meshy submits a one-call textured A-pose model request for GLB and FBX",async()=>{
 let seen;const task=await createTextTo3DTask("meshy","fantasy avatar",{env:{MESHY_API_KEY:"test-secret"},fetchImpl:async(url,options)=>{seen={url,options,body:JSON.parse(options.body)};return new Response(JSON.stringify({result:"mesh_task_12345678"}),{status:202})}});
 assert.equal(task.taskId,"mesh_task_12345678");assert.equal(seen.url,"https://api.meshy.ai/openapi/v2/text-to-3d");assert.equal(seen.body.ai_model,"meshy-7.5");assert.equal(seen.body.texture_model,"meshy-7");assert.equal(seen.body.pose_mode,"a-pose");assert.deepEqual(seen.body.target_formats,["glb","fbx"]);assert.equal(seen.options.headers.authorization,"Bearer test-secret");
});
test("Tripo v3 submits against the documented host and hides its key",async()=>{
 let seen;const task=await createTextTo3DTask("tripo","fantasy avatar",{env:{TRIPO_API_KEY:"test-secret"},fetchImpl:async(url,options)=>{seen={url,body:JSON.parse(options.body)};return new Response(JSON.stringify({code:0,data:{task_id:"task_abc123"}}),{status:200})}});
 assert.equal(task.taskId,"task_abc123");assert.equal(seen.url,"https://openapi.tripo3d.com/v3/generation/text-to-model");assert.equal(seen.body.model,"v3.5-20261108");assert.equal(JSON.stringify(task).includes("test-secret"),false);
});
test("task status is one-shot and strips insecure artifact URLs",async()=>{
 const task=await readTextTo3DTask("meshy","mesh_task_12345678",{env:{MESHY_API_KEY:"test-secret"},fetchImpl:async(url,options)=>{assert.equal(url,"https://api.meshy.ai/openapi/v2/tasks/mesh_task_12345678");assert.equal(options.headers.authorization,"Bearer test-secret");return new Response(JSON.stringify({status:"SUCCEEDED",progress:100,consumed_credits:30,output:{model_urls:{glb:"https://assets.meshy.ai/model.glb",fbx:"http://bad.example/a.fbx"},face_count:500,thumbnail_url:"https://assets.meshy.ai/preview.png"}}),{status:200})}});
 assert.equal(task.status,"succeeded");assert.equal(task.modelUrl,"https://assets.meshy.ai/model.glb");assert.equal(task.fbxUrl,null);assert.equal(task.consumedCredits,30);
});
test("missing keys fail closed before network access",async()=>{
 await assert.rejects(createTextTo3DTask("meshy","avatar",{env:{},fetchImpl:async()=>{throw new Error("must_not_run")}}),/provider_key_not_configured/);
});
