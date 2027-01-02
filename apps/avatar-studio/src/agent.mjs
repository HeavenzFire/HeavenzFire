import { randomUUID } from "node:crypto";

export const AGENT_TOOLS = Object.freeze([
  { name: "inspect_asset_library", description: "List imported local assets and their SHA-256 provenance." },
  { name: "inspect_avatar_agents", description: "Read the local Avatar Body agent registry, when its loopback service is available." },
  { name: "launch_desktop_tool", description: "Launch one configured desktop application: blender, unreal, unity, or krita." },
  { name: "generate_3d_asset", description: "Submit a text-to-3D cloud job to configured Meshy or Tripo. Requires explicit credit approval at execution time." }
]);

const TOOL_NAMES = new Set(AGENT_TOOLS.map(tool => tool.name));
const APP_IDS = new Set(["blender", "unreal", "unity", "krita"]);
const PROVIDERS = new Set(["meshy", "tripo"]);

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

export async function planCreativeTask(prompt, options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || fetch;
  if (typeof prompt !== "string" || !prompt.trim() || prompt.trim().length > 4000) {
    throw Object.assign(new Error("creative_brief_must_be_1_to_4000_characters"), { status: 400 });
  }
  const capabilities = AGENT_TOOLS.map(tool => ({ ...tool }));
  const system = [
    "You are the HeavenzFire Avatar Studio task planner.",
    "Convert the user's creative brief into a practical ordered plan using only the supplied tools.",
    "Return one JSON object only with keys summary and steps. steps is an array of at most 8 objects with keys tool, inputs, reason.",
    "Allowed tools and exact input shapes:",
    "inspect_asset_library: {}",
    "inspect_avatar_agents: {}",
    "launch_desktop_tool: { integration: blender|unreal|unity|krita }",
    "generate_3d_asset: { provider: meshy|tripo, prompt: string }",
    "Do not invent unavailable capabilities, claim any action is complete, or include shell commands, code execution, URLs, credentials, purchases, external posting, deletion, or physical actuation.",
    "Prefer local inspection and desktop tools. Never propose a cloud generation step unless it is clearly useful; that step needs explicit credit approval before execution.",
    "If a requested task cannot be achieved with the listed tools, explain that in summary rather than inventing a tool."
  ].join("\n");
  const response = await fetchImpl(gatewayUrl(env), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: env.HEAVENZFIRE_AI_MODEL || "heavenzfire-qwen-0.5b",
      stream: false,
      temperature: 0.2,
      max_tokens: 700,
      messages: [
        { role: "system", content: system + "\nTOOLS:\n" + JSON.stringify(capabilities) },
        { role: "user", content: prompt.trim() }
      ]
    })
  });
  if (!response.ok) throw Object.assign(new Error("local_model_gateway_http_" + response.status), { status: 503 });
  const payload = await response.json();
  const content = payload.choices?.[0]?.message?.content;
  const generated = parseModelJson(content);
  if (!Array.isArray(generated.steps) || generated.steps.length > 8) {
    throw Object.assign(new Error("agent_plan_steps_invalid"), { status: 502 });
  }
  const steps = generated.steps.map(step => {
    if (!step || typeof step !== "object" || !TOOL_NAMES.has(step.tool)) {
      throw Object.assign(new Error("agent_plan_contains_unknown_tool"), { status: 502 });
    }
    const inputs = step.inputs && typeof step.inputs === "object" && !Array.isArray(step.inputs) ? step.inputs : {};
    if (step.tool === "inspect_asset_library" || step.tool === "inspect_avatar_agents") {
      if (Object.keys(inputs).length) throw Object.assign(new Error("agent_plan_inputs_invalid"), { status: 502 });
      return { id: randomUUID(), tool: step.tool, inputs: {}, reason: String(step.reason || "").slice(0, 240) };
    }
    if (step.tool === "launch_desktop_tool") {
      if (!APP_IDS.has(inputs.integration)) throw Object.assign(new Error("agent_plan_integration_invalid"), { status: 502 });
      return { id: randomUUID(), tool: step.tool, inputs: { integration: inputs.integration }, reason: String(step.reason || "").slice(0, 240) };
    }
    if (!PROVIDERS.has(inputs.provider) || typeof inputs.prompt !== "string" || !inputs.prompt.trim() || inputs.prompt.length > 800) {
      throw Object.assign(new Error("agent_plan_generation_inputs_invalid"), { status: 502 });
    }
    return { id: randomUUID(), tool: step.tool, inputs: { provider: inputs.provider, prompt: inputs.prompt.trim() }, reason: String(step.reason || "").slice(0, 240) };
  });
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
  for (const step of input.steps) {
    if (!step || typeof step !== "object" || !TOOL_NAMES.has(step.tool)) {
      throw Object.assign(new Error("plan_tool_invalid"), { status: 400 });
    }
    const data = step.inputs && typeof step.inputs === "object" && !Array.isArray(step.inputs) ? step.inputs : {};
    if (step.tool === "inspect_asset_library") {
      results.push({ tool: step.tool, result: await services.listAssets() });
    } else if (step.tool === "inspect_avatar_agents") {
      const response = await services.fetch("http://127.0.0.1:8799/api/agents");
      if (!response.ok) throw Object.assign(new Error("avatar_body_service_unavailable"), { status: 503 });
      results.push({ tool: step.tool, result: await response.json() });
    } else if (step.tool === "launch_desktop_tool") {
      if (!APP_IDS.has(data.integration)) throw Object.assign(new Error("integration_invalid"), { status: 400 });
      results.push({ tool: step.tool, result: await services.launchIntegration(data.integration) });
    } else if (step.tool === "generate_3d_asset") {
      if (input.allowCloudCredits !== true) {
        throw Object.assign(new Error("explicit_cloud_credit_approval_required"), { status: 400 });
      }
      if (!PROVIDERS.has(data.provider) || typeof data.prompt !== "string" || !data.prompt.trim() || data.prompt.length > 800) {
        throw Object.assign(new Error("generation_inputs_invalid"), { status: 400 });
      }
      results.push({ tool: step.tool, result: await services.createTextTo3DTask(data.provider, data.prompt) });
    }
  }
  return { ok: true, results };
}
