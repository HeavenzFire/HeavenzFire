const DEFAULTS = {
  mcpEndpoint: "http://127.0.0.1:18888/mcp",
  brainName: "dots-router",
  localModel: "qwen2.5:0.5b",
  hostedRotation: ["gpt", "gemini", "grok"],
  hostedEnabled: false,
  killSwitch: false
};
const SAFE_TOOLS = new Set(["heavenzfire_status", "list_files", "read_file"]);
const LOCAL_INFERENCE_TOOLS = new Set(["brain_infer", "dots_infer", "local_inference", "ollama_chat", "inference_route"]);
const HOSTED_INFERENCE_TOOLS = new Set(["brain_infer", "dots_infer", "inference_route"]);
let rpcId = 0;
let sessionId = null;
let initializedEndpoint = null;

chrome.runtime.onInstalled.addListener(async () => {
  const current = await chrome.storage.local.get(Object.keys(DEFAULTS));
  await chrome.storage.local.set(Object.fromEntries(Object.entries(DEFAULTS).filter(([k]) => current[k] === undefined)));
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});
chrome.action.onClicked.addListener(async tab => {
  if (tab?.windowId) await chrome.sidePanel.open({ windowId: tab.windowId });
});
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      if (message?.type === "mcp-status") return sendResponse(await discoverTools());
      if (message?.type === "mcp-tool") return sendResponse(await callSafeTool(message.name, message.args || {}));
      if (message?.type === "brain") return sendResponse(await infer(message.prompt, message.allowHosted === true));
      if (message?.type === "kill") {
        await chrome.storage.local.set({ killSwitch: Boolean(message.enabled) });
        return sendResponse({ ok: true, killSwitch: Boolean(message.enabled) });
      }
      if (message?.type === "settings") {
        const s = await chrome.storage.local.get(Object.keys(DEFAULTS));
        return sendResponse({ ok: true, settings: s });
      }
      sendResponse({ ok: false, error: "unsupported_message" });
    } catch (error) {
      sendResponse({ ok: false, error: String(error?.message || error) });
    }
  })();
  return true;
});

function loopbackEndpoint(value) {
  const u = new URL(value);
  if (!["127.0.0.1", "localhost", "::1"].includes(u.hostname) || u.port !== "18888" || u.protocol !== "http:") {
    throw new Error("MCP endpoint must be HTTP loopback on port 18888; remote endpoints are denied");
  }
  return u.toString();
}
async function rpc(method, params = {}) {
  const s = await chrome.storage.local.get(["mcpEndpoint"]);
  const endpoint = loopbackEndpoint(s.mcpEndpoint || DEFAULTS.mcpEndpoint);
  if (initializedEndpoint !== endpoint) { initializedEndpoint = null; sessionId = null; }
  const headers = { "content-type": "application/json", "accept": "application/json, text/event-stream" };
  if (sessionId) headers["mcp-session-id"] = sessionId;
  const response = await fetch(endpoint, {
    method: "POST", headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
    cache: "no-store", credentials: "omit"
  });
  if (!response.ok) throw new Error("MCP_HTTP_" + response.status);
  const sid = response.headers.get("mcp-session-id");
  if (sid) sessionId = sid;
  const contentType = response.headers.get("content-type") || "";
  let payload;
  if (contentType.includes("text/event-stream")) {
    const raw = await response.text();
    const dataLine = raw.split(/\r?\n/).find(line => line.startsWith("data:"));
    if (!dataLine) throw new Error("MCP_SSE_RESPONSE_MISSING_DATA");
    payload = JSON.parse(dataLine.slice(5).trim());
  } else {
    const raw = await response.text();
    payload = raw ? JSON.parse(raw) : {};
  }
  if (payload.error) throw new Error(payload.error.message || "MCP_RPC_ERROR");
  return payload.result || {};
}
async function ensureInitialized() {
  if (initializedEndpoint) return;
  await rpc("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "HeavenzFire-Spirit-Intelligence", version: "0.1.0" }
  });
  await rpc("notifications/initialized", {});
  initializedEndpoint = true;
}
async function listTools() {
  await ensureInitialized();
  const result = await rpc("tools/list", {});
  return Array.isArray(result.tools) ? result.tools : [];
}
async function discoverTools() {
  const settings = await chrome.storage.local.get(["killSwitch", "mcpEndpoint", "brainName", "localModel"]);
  if (settings.killSwitch) return { ok: false, killed: true, error: "human_kill_switch_enabled" };
  const tools = await listTools();
  const visible = tools.filter(t => SAFE_TOOLS.has(t.name) || LOCAL_INFERENCE_TOOLS.has(t.name));
  return {
    ok: true,
    endpoint: settings.mcpEndpoint || DEFAULTS.mcpEndpoint,
    brain: settings.brainName || DEFAULTS.brainName,
    model: settings.localModel || DEFAULTS.localModel,
    tools: visible.map(t => ({ name: t.name, description: t.description || "", inputSchema: t.inputSchema || {} })),
    deniedTools: tools.filter(t => !SAFE_TOOLS.has(t.name) && !LOCAL_INFERENCE_TOOLS.has(t.name)).map(t => t.name)
  };
}
async function callSafeTool(name, args) {
  const settings = await chrome.storage.local.get(["killSwitch"]);
  if (settings.killSwitch) throw new Error("human_kill_switch_enabled");
  if (!SAFE_TOOLS.has(name)) throw new Error("tool_not_allowlisted");
  const tools = await listTools();
  const tool = tools.find(t => t.name === name);
  if (!tool) throw new Error("tool_not_advertised_by_own_mcp");
  return rpc("tools/call", { name, arguments: args });
}
function inferenceArgs(tool, prompt, model, provider) {
  const props = tool.inputSchema?.properties || {};
  const args = {};
  const promptKey = ["prompt", "input", "text", "query"].find(k => props[k]);
  const modelKey = ["model", "model_name"].find(k => props[k]);
  const providerKey = ["provider", "route", "backend"].find(k => props[k]);
  if (!promptKey) throw new Error("inference_tool_schema_has_no_supported_prompt_field");
  args[promptKey] = prompt;
  if (modelKey) args[modelKey] = model;
  if (provider && providerKey) args[providerKey] = provider;
  return args;
}
async function infer(prompt, allowHosted) {
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 12000) throw new Error("prompt_invalid_or_too_large");
  const settings = await chrome.storage.local.get(["killSwitch", "brainName", "localModel", "hostedEnabled", "hostedRotation"]);
  if (settings.killSwitch) throw new Error("human_kill_switch_enabled");
  const tools = await listTools();
  const localTool = tools.find(t => LOCAL_INFERENCE_TOOLS.has(t.name));
  if (localTool) {
    try {
      const local = await rpc("tools/call", {
        name: localTool.name,
        arguments: inferenceArgs(localTool, prompt, settings.localModel || DEFAULTS.localModel, "local")
      });
      return { ok: true, lane: "LOCAL", brain: settings.brainName || DEFAULTS.brainName, model: settings.localModel || DEFAULTS.localModel, tool: localTool.name, result: local };
    } catch (error) {
      if (!allowHosted || settings.hostedEnabled !== true) {
        return { ok: false, lane: "LOCAL_GAP", hosted: "GAP", error: String(error.message || error) };
      }
    }
  } else if (!allowHosted || settings.hostedEnabled !== true) {
    return { ok: false, lane: "LOCAL_GAP", hosted: "GAP", error: "no_named_local_inference_tool_advertised_by_own_MCP" };
  }
  if (!allowHosted || settings.hostedEnabled !== true) return { ok: false, lane: "LOCAL_GAP", hosted: "GAP", error: "hosted_inference_disabled_or_not_consented_for_this_turn" };
  const hostedTool = tools.find(t => HOSTED_INFERENCE_TOOLS.has(t.name));
  if (!hostedTool) return { ok: false, lane: "HOSTED_GAP", hosted: "GAP", error: "no_MCP_hosted_rotation_tool_advertised" };
  const rotation = Array.isArray(settings.hostedRotation) ? settings.hostedRotation : DEFAULTS.hostedRotation;
  const outcomes = [];
  for (const provider of rotation) {
    if (!["gpt", "gemini", "grok"].includes(provider)) continue;
    try {
      const result = await rpc("tools/call", {
        name: hostedTool.name,
        arguments: inferenceArgs(hostedTool, prompt, provider, provider)
      });
      return { ok: true, lane: "HOSTED", hosted: "MEASURED_RESPONSE", provider, tool: hostedTool.name, result };
    } catch (error) {
      outcomes.push({ provider, error: String(error.message || error) });
    }
  }
  return { ok: false, lane: "HOSTED_GAP", hosted: "GAP", outcomes };
}
