import test from "node:test";
import assert from "node:assert/strict";
import {planCreativeTask,executeCreativePlan} from "../src/agent.mjs";
test("local planner uses a loopback gateway and validates typed tools",async()=>{
 let request;const plan=await planCreativeTask("Inspect my assets then open Blender",{env:{HEAVENZFIRE_AI_MODEL:"local-test"},fetchImpl:async(url,options)=>{request={url,body:JSON.parse(options.body)};return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({summary:"Inspect then open Blender",steps:[{tool:"inspect_asset_library",inputs:{},reason:"Inventory"},{tool:"launch_desktop_tool",inputs:{integration:"blender"},reason:"Edit model"}]})}}]}),{status:200})}});
 assert.equal(request.url,"http://127.0.0.1:11800/v1/chat/completions");assert.equal(request.body.model,"local-test");assert.equal(plan.steps.length,2);assert.ok(plan.steps.every(x=>x.id));
 await assert.rejects(planCreativeTask("x",{env:{HEAVENZFIRE_AI_URL:"https://example.com/v1"},fetchImpl:async()=>{throw Error("must_not_run")}}),/loopback_http/);
});
test("unlisted tools from the model are rejected",async()=>{
 await assert.rejects(planCreativeTask("run shell",{env:{},fetchImpl:async()=>new Response(JSON.stringify({choices:[{message:{content:'{"summary":"x","steps":[{"tool":"run_shell","inputs":{}}]}'}}]}),{status:200})}),/unknown_tool/);
});
test("executor needs plan approval and separately gates credit-consuming generation",async()=>{
 const services={listAssets:async()=>[{id:"asset"}],launchIntegration:async()=>({launched:true}),createTextTo3DTask:async(provider)=>({provider,status:"submitted"}),fetch:async()=>new Response(JSON.stringify({agents:[]}),{status:200})};
 const safe=[{tool:"inspect_asset_library",inputs:{}}];
 await assert.rejects(executeCreativePlan({approved:false,steps:safe},services),/approval_required/);
 assert.equal((await executeCreativePlan({approved:true,steps:safe},services)).results[0].result[0].id,"asset");
 const gen=[{tool:"generate_3d_asset",inputs:{provider:"meshy",prompt:"an avatar"}}];
 await assert.rejects(executeCreativePlan({approved:true,steps:gen},services),/cloud_credit_approval_required/);
 assert.equal((await executeCreativePlan({approved:true,allowCloudCredits:true,steps:gen},services)).results[0].result.provider,"meshy");
});
