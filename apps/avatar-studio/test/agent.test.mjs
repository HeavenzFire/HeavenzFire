import test from "node:test";
import assert from "node:assert/strict";
import { planCreativeTask, executeCreativePlan, validateSceneToolInput } from "../src/agent.mjs";

test("planner uses loopback gateway and validates typed tools", async () => {
  let request;
  const plan = await planCreativeTask("Make a box and export it", {
    env: { HEAVENZFIRE_AI_MODEL: "local-test" },
    fetchImpl: async (url, options) => {
      request = { url, body: JSON.parse(options.body) };
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
        summary: "Create a box and save a GLB.",
        steps: [
          { tool: "create_scene_primitive", inputs: { primitive: "box" }, reason: "Start scene." },
          { tool: "export_scene_glb", inputs: {}, reason: "Save scene." }
        ]
      }) } }] }), { status: 200 });
    }
  });
  assert.equal(request.url, "http://127.0.0.1:11800/v1/chat/completions");
  assert.equal(request.body.model, "local-test");
  assert.ok(request.body.messages[0].content.includes("create_scene_primitive"));
  assert.deepEqual(plan.steps.map(step => step.tool), ["create_scene_primitive", "export_scene_glb"]);
  assert.ok(plan.steps.every(step => step.id));
  await assert.rejects(planCreativeTask("x", {
    env: { HEAVENZFIRE_AI_URL: "https://example.com/v1" },
    fetchImpl: async () => { throw new Error("must_not_run"); }
  }), /loopback_http/);
});

test("planner rejects unlisted tools and unsafe scene inputs", async () => {
  await assert.rejects(planCreativeTask("run shell", {
    env: {},
    fetchImpl: async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"summary":"x","steps":[{"tool":"run_shell","inputs":{}}]}' } }] }), { status: 200 })
  }), /unknown_tool/);
  await assert.rejects(planCreativeTask("create unsupported geometry", {
    env: {},
    fetchImpl: async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"summary":"x","steps":[{"tool":"create_scene_primitive","inputs":{"primitive":"torus"}}]}' } }] }), { status: 200 })
  }), /scene_primitive_unsupported/);
});

test("scene tool validation bounds transforms and material values", () => {
  assert.deepEqual(validateSceneToolInput("create_scene_primitive", { primitive: "sphere" }), { primitive: "sphere" });
  assert.deepEqual(validateSceneToolInput("transform_selected_object", {
    position: { x: 4, z: -3 }, rotationDegrees: { y: 45 }, scale: { x: 2 }
  }), { position: { x: 4, z: -3 }, rotationDegrees: { y: 45 }, scale: { x: 2 } });
  assert.deepEqual(validateSceneToolInput("set_selected_material", { color: "#AABBCC", roughness: 0.5 }), { color: "#AABBCC", roughness: 0.5 });
  assert.throws(() => validateSceneToolInput("transform_selected_object", { scale: { x: 0 } }), /finite|scale/);
  assert.throws(() => validateSceneToolInput("set_selected_material", { color: "red" }), /color_invalid/);
});

test("executor requires approval, separately gates cloud credits, and returns browser actions", async () => {
  const services = {
    listAssets: async () => [{ id: "123e4567-e89b-42d3-a456-426614174000", extension: "glb", name: "avatar.glb" }],
    launchIntegration: async id => ({ launched: id }),
    createTextTo3DTask: async provider => ({ provider, status: "submitted" }),
    fetch: async () => new Response(JSON.stringify({ agents: [] }), { status: 200 })
  };
  const safe = [{ tool: "create_scene_primitive", inputs: { primitive: "box" } }];
  await assert.rejects(executeCreativePlan({ approved: false, steps: safe }, services), /approval_required/);
  const created = await executeCreativePlan({ approved: true, steps: safe }, services);
  assert.deepEqual(created.results[0].result, { clientAction: "create_scene_primitive", inputs: { primitive: "box" } });

  const load = await executeCreativePlan({
    approved: true, steps: [{ tool: "load_scene_asset", inputs: { assetId: "123e4567-e89b-42d3-a456-426614174000" } }]
  }, services);
  assert.equal(load.results[0].result.clientAction, "load_scene_asset");
  await assert.rejects(executeCreativePlan({
    approved: true, steps: [{ tool: "load_scene_asset", inputs: { assetId: "223e4567-e89b-42d3-a456-426614174000" } }]
  }, services), /scene_glb_asset_not_found/);

  const gen = [{ tool: "generate_3d_asset", inputs: { provider: "meshy", prompt: "an avatar" } }];
  await assert.rejects(executeCreativePlan({ approved: true, steps: gen }, services), /credit_approval_required/);
  assert.equal((await executeCreativePlan({
    approved: true, allowCloudCredits: true, steps: gen
  }, services)).results[0].result.provider, "meshy");
});

test("planner receives bounded local asset and current scene context", async () => {
  let system;
  await planCreativeTask("Load my character and show its skeleton", {
    env: { HEAVENZFIRE_AI_MODEL: "local-test" },
    assets: [{ id: "123e4567-e89b-42d3-a456-426614174000", name: "Hero.glb", extension: "glb", bytes: 4096, storageName: "private-internal-name" }],
    scene: { objectCount: 2, hasSelection: true, selectedName: "Chest", hasRiggedMesh: true, boneCount: 42, animationCount: 3 },
    fetchImpl: async (_url, options) => {
      system = JSON.parse(options.body).messages[0].content;
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"summary":"Load and inspect the rig","steps":[{"tool":"load_scene_asset","inputs":{"assetId":"123e4567-e89b-42d3-a456-426614174000"},"reason":"Load Hero"}]}' } }] }), { status: 200 });
    }
  });
  assert.ok(system.includes("Hero.glb"));
  assert.ok(system.includes("Chest"));
  assert.ok(system.includes("boneCount"));
  assert.equal(system.includes("private-internal-name"), false);
});

test("planner exposes the native Blender worker only when its executable is verified", async () => {
  const responseFor = content => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
  const rawPlan = JSON.stringify({
    summary: "Create a native rigged blockout.",
    steps: [{ tool: "build_rigged_avatar_blockout", inputs: { displayName: "Hero" }, reason: "Create editable Blender source." }]
  });
  await assert.rejects(planCreativeTask("Build a rigged avatar", {
    env: {},
    blenderAvailable: false,
    fetchImpl: async () => responseFor(rawPlan)
  }), /blender_authoring_not_configured/);

  let system;
  const plan = await planCreativeTask("Build a rigged avatar named Hero", {
    env: {},
    blenderAvailable: true,
    fetchImpl: async (_url, options) => {
      system = JSON.parse(options.body).messages[0].content;
      return responseFor(rawPlan);
    }
  });
  assert.ok(system.includes("build_rigged_avatar_blockout"));
  assert.deepEqual(plan.steps[0].inputs, { displayName: "Hero" });
});

test("approved Blender task runs only through the configured worker service", async () => {
  let received;
  const result = await executeCreativePlan({
    approved: true,
    steps: [{ tool: "build_rigged_avatar_blockout", inputs: { displayName: "Agent Avatar" } }]
  }, {
    createBlenderBlockout: async input => {
      received = input;
      return { blenderVersion: "test", jointCount: 16, assets: [{ extension: "blend" }, { extension: "glb" }, { extension: "fbx" }] };
    }
  });
  assert.deepEqual(received, { displayName: "Agent Avatar" });
  assert.equal(result.results[0].result.jointCount, 16);
  await assert.rejects(executeCreativePlan({
    approved: true,
    steps: [{ tool: "build_rigged_avatar_blockout", inputs: { displayName: "No Worker" } }]
  }, {}), /blender_authoring_not_configured/);
});
