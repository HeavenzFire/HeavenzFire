import { randomUUID } from "node:crypto";
import { primitiveSpec, parseTransformValue } from "./editor-contracts.mjs";
import { validateBlockoutInput } from "./blender-worker.mjs";

export const AGENT_TOOLS = Object.freeze([
  { name: "inspect_asset_library", description: "List imported local assets and their SHA-256 provenance." },
  { name: "inspect_avatar_agents", description: "Read the local Avatar Body agent registry, when its loopback service is available." },
  { name: "launch_desktop_tool", description: "Launch one configured desktop application: blender, unreal, unity, or krita." },
  { name: "build_rigged_avatar_blockout", description: "Run the owned Blender worker to build a rigged humanoid blockout with Idle/Greet clips, save .blend, and export GLB plus FBX." },
  { name: "generate_3d_asset", description: "Submit a text-to-3D cloud job to configured Meshy or Tripo. Requires explicit credit approval at execution time." },
  { name: "load_scene_asset", description: "Load a GLB asset from the current local asset library into the browser scene editor." },
  { name: "create_scene_primitive", description: "Create a box, sphere, or cylinder in the browser 3D scene." },
  { name: "transform_selected_object", description: "Set selected object world position, Euler rotation in degrees, and/or scale." },
  { name: "set_selected_material", description: "Set the selected object's material base colour, roughness, and/or metalness." },
  { name: "select_rig_bone", description: "Select a bone by exact name on an imported rigged GLB." },
  { name: "set_skeleton_visibility", description: "Show or hide the imported rig skeleton helper." },
  { name: "export_scene_glb", description: "Export the current browser scene to a GLB and save it to the local asset vault." }
]);

const TOOL_NAMES = new Set(AGENT_TOOLS.map(tool => tool.name));
const APP_IDS = new Set(["blender", "unreal", "unity", "krita"]);
const PROVIDERS = new Set(["meshy", "tripo"]);
const CLIENT_TOOLS = new Set([
  "load_scene_asset", "create_scene_primitive", "transform_selected_object",
  "set_selected_material", "select_rig_bone", "set_skeleton_visibility", "export_scene_glb"
]);

function invalid(message, status = 502) {
  throw Object.assign(new Error(message), { status });
}
function onlyKeys(input, allowed) {
  return Object.keys(input).every(key => allowed.includes(key));
}
function normalizeAxisGroup(value, kind, field) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value) || !onlyKeys(value, ["x", "y", "z"])) {
    invalid(field + "_invalid");
  }
  const result = {};
  for (const axis of ["x", "y", "z"]) {
    if (value[axis] !== undefined) {
      if (typeof value[axis] !== "number" || !Number.isFinite(value[axis])) invalid(field + "_must_be_finite");
      const bounded = parseTransformValue(value[axis], kind);
      if (bounded !== value[axis]) invalid(field + "_out_of_range");
      result[axis] = bounded;
    }
  }
  if (!Object.keys(result).length) invalid(field + "_empty");
  return result;
}
export function validateSceneToolInput(tool, input) {
  if (!CLIENT_TOOLS.has(tool)) invalid("scene_tool_unsupported");
  if (!input || typeof input !== "object" || Array.isArray(input)) invalid("scene_tool_inputs_invalid");
  if (tool === "create_scene_primitive") {
    if (!onlyKeys(input, ["primitive"])) invalid("scene_primitive_inputs_invalid");
    try { primitiveSpec(input.primitive); } catch { invalid("scene_primitive_unsupported"); }
    return { primitive: input.primitive };
  }
  if (tool === "load_scene_asset") {
    if (!onlyKeys(input, ["assetId"]) || typeof input.assetId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.assetId)) {
      invalid("scene_asset_id_invalid");
    }
    return { assetId: input.assetId };
  }
  if (tool === "transform_selected_object") {
    if (!onlyKeys(input, ["position", "rotationDegrees", "scale"])) invalid("scene_transform_inputs_invalid");
    const position = normalizeAxisGroup(input.position, "position", "position");
    const rotationDegrees = normalizeAxisGroup(input.rotationDegrees, "rotation", "rotation");
    const scale = normalizeAxisGroup(input.scale, "scale", "scale");
    if (!position && !rotationDegrees && !scale) invalid("scene_transform_empty");
    return {
      ...(position ? { position } : {}),
      ...(rotationDegrees ? { rotationDegrees } : {}),
      ...(scale ? { scale } : {})
    };
  }
  if (tool === "set_selected_material") {
    if (!onlyKeys(input, ["color", "roughness", "metalness"])) invalid("scene_material_inputs_invalid");
    const result = {};
    if (input.color !== undefined) {
      if (typeof input.color !== "string" || !/^#[0-9a-f]{6}$/i.test(input.color)) invalid("scene_material_color_invalid");
      result.color = input.color;
    }
    for (const key of ["roughness", "metalness"]) {
      if (input[key] !== undefined) {
        const value = Number(input[key]);
        if (!Number.isFinite(value) || value < 0 || value > 1) invalid("scene_material_" + key + "_invalid");
        result[key] = value;
      }
    }
    if (!Object.keys(result).length) invalid("scene_material_inputs_empty");
    return result;
  }
  if (tool === "select_rig_bone") {
    if (!onlyKeys(input, ["boneName"]) || typeof input.boneName !== "string" ||
        !input.boneName.trim() || input.boneName.length > 100) invalid("scene_bone_name_invalid");
    return { boneName: input.boneName.trim() };
  }
  if (tool === "set_skeleton_visibility") {
    if (!onlyKeys(input, ["visible"]) || typeof input.visible !== "boolean") invalid("scene_skeleton_visibility_invalid");
    return { visible: input.visible };
  }
  if (tool === "export_scene_glb") {
    if (Object.keys(input).length) invalid("scene_export_inputs_invalid");
    return {};
  }
  invalid("scene_tool_unsupported");
}

function gatewayUrl(env) {
  const raw = env.HEAVENZFIRE_AI_URL || "http://127.0.0.1:11800/v1";
  let url;
  try { url = new URL(raw); }
  catch { throw Object.assign(new Error("local_model_gateway_url_invalid"), { status: 503 }); }
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
      url.username || url.password || url.search || url.hash) {
    throw Object.assign(new Error("agent_model_gateway_must_be_loopback_http"), { status: 503 });
  }
  return url.toString().replace(/\/$/, "") + "/chat/completions";
}
function parseModelJson(value) {
  if (typeof value !== "string") throw new Error("agent_model_response_missing");
  const cleaned = value.trim().replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "");
  const start = cleaned.indexOf("{"), end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("agent_model_did_not_return_json");
  return JSON.parse(cleaned.slice(start, end + 1));
}
function normalizePlannerStep(step, options = {}) {
  if (!step || typeof step !== "object" || !TOOL_NAMES.has(step.tool)) invalid("agent_plan_contains_unknown_tool");
  const inputs = step.inputs && typeof step.inputs === "object" && !Array.isArray(step.inputs) ? step.inputs : {};
  let normalized;
  if (step.tool === "inspect_asset_library" || step.tool === "inspect_avatar_agents" || step.tool === "export_scene_glb") {
    if (Object.keys(inputs).length) invalid("agent_plan_inputs_invalid");
    normalized = {};
  } else if (step.tool === "launch_desktop_tool") {
    if (!onlyKeys(inputs, ["integration"]) || !APP_IDS.has(inputs.integration)) invalid("agent_plan_integration_invalid");
    normalized = { integration: inputs.integration };
  } else if (step.tool === "build_rigged_avatar_blockout") {
    if (options.blenderAvailable !== true) invalid("blender_authoring_not_configured");
    if (!onlyKeys(inputs, ["displayName"])) invalid("blender_blockout_inputs_invalid");
    try { normalized = validateBlockoutInput(inputs); }
    catch (error) { invalid(error.message || "blender_blockout_inputs_invalid"); }
  } else if (step.tool === "generate_3d_asset") {
    if (!onlyKeys(inputs, ["provider", "prompt"]) || !PROVIDERS.has(inputs.provider) ||
        typeof inputs.prompt !== "string" || !inputs.prompt.trim() || inputs.prompt.length > 800) {
      invalid("agent_plan_generation_inputs_invalid");
    }
    normalized = { provider: inputs.provider, prompt: inputs.prompt.trim() };
  } else {
    normalized = validateSceneToolInput(step.tool, inputs);
  }
  return {
    id: randomUUID(), tool: step.tool, inputs: normalized,
    reason: String(step.reason || "").slice(0, 240)
  };
}

export async function planCreativeTask(prompt, options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || fetch;
  if (typeof prompt !== "string" || !prompt.trim() || prompt.trim().length > 4000) {
    throw Object.assign(new Error("creative_brief_must_be_1_to_4000_characters"), { status: 400 });
  }
  const blenderAvailable = options.blenderAvailable === true;
  const capabilities = AGENT_TOOLS.filter(tool => tool.name !== "build_rigged_avatar_blockout" || blenderAvailable);
  const assets = Array.isArray(options.assets) ? options.assets.slice(0, 200).map(asset => ({
    id: asset.id, name: asset.name, extension: asset.extension, bytes: asset.bytes
  })) : [];
  const sceneInput = options.scene && typeof options.scene === "object" ? options.scene : {};
  const scene = {
    objectCount: Number.isInteger(sceneInput.objectCount) ? Math.max(0, Math.min(10000, sceneInput.objectCount)) : 0,
    hasSelection: sceneInput.hasSelection === true,
    selectedName: typeof sceneInput.selectedName === "string" ? sceneInput.selectedName.slice(0, 100) : null,
    hasRiggedMesh: sceneInput.hasRiggedMesh === true,
    boneCount: Number.isInteger(sceneInput.boneCount) ? Math.max(0, Math.min(10000, sceneInput.boneCount)) : 0,
    animationCount: Number.isInteger(sceneInput.animationCount) ? Math.max(0, Math.min(10000, sceneInput.animationCount)) : 0
  };
  const system = [
    "You are the HeavenzFire Avatar Studio creative director.",
    "Convert the user's creative brief into a practical ordered plan using only the supplied tools.",
    "Return one JSON object only with keys summary and steps. steps is an array of at most 8 objects with keys tool, inputs, reason.",
    "Allowed tools and exact input shapes:",
    "inspect_asset_library: {}",
    "inspect_avatar_agents: {}",
    "launch_desktop_tool: { integration: blender|unreal|unity|krita }",
    "build_rigged_avatar_blockout: { displayName?: string } (only when the local Blender executable is verified)",
    "generate_3d_asset: { provider: meshy|tripo, prompt: string }",
    "load_scene_asset: { assetId: an exact id from the supplied local asset library; only choose a GLB }",
    "create_scene_primitive: { primitive: box|sphere|cylinder }",
    "transform_selected_object: { position?: {x?:number,y?:number,z?:number}, rotationDegrees?: {x?:number,y?:number,z?:number}, scale?: {x?:number,y?:number,z?:number} }",
    "set_selected_material: { color?: #RRGGBB, roughness?: number from 0 to 1, metalness?: number from 0 to 1 }",
    "select_rig_bone: { boneName: exact bone name }",
    "set_skeleton_visibility: { visible: boolean }",
    "export_scene_glb: {}",
    "Only propose tools that advance the brief. A transform or material edit needs a selected object; bone selection and skeleton visibility need a rigged GLB loaded first.",
    "Do not invent unavailable capabilities, claim any action is complete, or include shell commands, code execution, URLs, credentials, purchases, external posting, deletion, or physical actuation.",
    "Verified Blender authoring availability: " + (blenderAvailable ? "available" : "unavailable; do not propose Blender background authoring") + ".",
    "A cloud generation action requires separate explicit user credit approval before execution.",
    "If a requested task cannot be achieved with the listed tools, explain that in summary rather than inventing a tool."
  ].join("\n");
  const response = await fetchImpl(gatewayUrl(env), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: env.HEAVENZFIRE_AI_MODEL || "heavenzfire-qwen-0.5b",
      stream: false,
      temperature: 0.2,
      max_tokens: 1100,
      messages: [
        { role: "system", content: system + "\nTOOLS:\n" + JSON.stringify(capabilities) + "\nLOCAL_ASSETS:\n" + JSON.stringify(assets) + "\nCURRENT_SCENE:\n" + JSON.stringify(scene) },
        { role: "user", content: prompt.trim() }
      ]
    })
  });
  if (!response.ok) throw Object.assign(new Error("local_model_gateway_http_" + response.status), { status: 503 });
  const payload = await response.json();
  const generated = parseModelJson(payload.choices?.[0]?.message?.content);
  if (!Array.isArray(generated.steps) || generated.steps.length > 8) invalid("agent_plan_steps_invalid");
  const steps = generated.steps.map(step => normalizePlannerStep(step, { blenderAvailable }));
  return {
    schema: "heavenzfire.avatar-studio.plan.v1",
    planId: randomUUID(),
    model: env.HEAVENZFIRE_AI_MODEL || "heavenzfire-qwen-0.5b",
    summary: String(generated.summary || "Creative task plan prepared.").slice(0, 500),
    steps
  };
}

export async function executeCreativePlan(input, services) {
  if (!input || input.approved !== true || !Array.isArray(input.steps) || !input.steps.length || input.steps.length > 8) {
    throw Object.assign(new Error("explicit_plan_approval_required"), { status: 400 });
  }
  const results = [];
  for (const rawStep of input.steps) {
    if (!rawStep || typeof rawStep !== "object" || !TOOL_NAMES.has(rawStep.tool)) invalid("plan_tool_invalid", 400);
    const normalized = normalizePlannerStep(rawStep, { blenderAvailable: typeof services.createBlenderBlockout === "function" });
    const { tool, inputs } = normalized;
    if (tool === "inspect_asset_library") {
      results.push({ tool, result: await services.listAssets() });
    } else if (tool === "inspect_avatar_agents") {
      const response = await services.fetch("http://127.0.0.1:8799/api/agents");
      if (!response.ok) throw Object.assign(new Error("avatar_body_service_unavailable"), { status: 503 });
      results.push({ tool, result: await response.json() });
    } else if (tool === "launch_desktop_tool") {
      results.push({ tool, result: await services.launchIntegration(inputs.integration) });
    } else if (tool === "build_rigged_avatar_blockout") {
      if (typeof services.createBlenderBlockout !== "function") invalid("blender_authoring_not_configured", 409);
      results.push({ tool, result: await services.createBlenderBlockout(inputs) });
    } else if (tool === "generate_3d_asset") {
      if (input.allowCloudCredits !== true) {
        throw Object.assign(new Error("explicit_cloud_credit_approval_required"), { status: 400 });
      }
      results.push({ tool, result: await services.createTextTo3DTask(inputs.provider, inputs.prompt) });
    } else if (CLIENT_TOOLS.has(tool)) {
      if (tool === "load_scene_asset") {
        const assets = await services.listAssets();
        const asset = assets.find(item => item.id === inputs.assetId && item.extension === "glb");
        if (!asset) throw Object.assign(new Error("scene_glb_asset_not_found"), { status: 404 });
      }
      results.push({ tool, result: { clientAction: tool, inputs } });
    }
  }
  return { ok: true, results };
}
