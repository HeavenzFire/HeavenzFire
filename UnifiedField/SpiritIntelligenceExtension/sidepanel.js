import { sealReceipt } from "./receipts.js";
const $ = id => document.getElementById(id);
const convo = $("conversation");
let lastAnswer = "";
let recognition = null;
function addBubble(role, text, meta = "") {
  const el = document.createElement("article"); el.className = "bubble " + role;
  const small = document.createElement("small"); small.textContent = meta || role;
  const body = document.createElement("div"); body.textContent = text;
  el.append(small, body); convo.append(el); convo.scrollTop = convo.scrollHeight;
}
async function saveMemory(role, content) {
  if (/\b(password|passphrase|secret|api[_ -]?key|access[_ -]?token|private key|child|minor|survivor|patient|medical record|self[- ]harm|suicid)\b/i.test(String(content))) return false;
  const now = Date.now(), cutoff = now - 30 * 86400000;
  const data = await chrome.storage.local.get(["hf_memory"]);
  const memory = (Array.isArray(data.hf_memory) ? data.hf_memory : []).filter(x => Date.parse(x.createdAt) >= cutoff);
  memory.push({ role, content: String(content).slice(0, 12000), createdAt: new Date(now).toISOString() });
  await chrome.storage.local.set({ hf_memory: memory.slice(-500) });
}
async function pruneMemory() {
  const data = await chrome.storage.local.get(["hf_memory"]);
  const cutoff = Date.now() - 30 * 86400000;
  const memory = (data.hf_memory || []).filter(x => Date.parse(x.createdAt) >= cutoff);
  await chrome.storage.local.set({ hf_memory: memory });
}
async function message(type, extra = {}) {
  return chrome.runtime.sendMessage({ type, ...extra });
}
async function refresh() {
  $("connection").textContent = "Checking own MCP…";
  const r = await message("mcp-status");
  if (!r?.ok) { $("connection").textContent = r?.killed ? "KILL SWITCH" : "MCP GAP"; return r; }
  $("connection").textContent = "Own MCP connected · " + r.tools.length + " allowlisted";
  $("brainState").textContent = "Brain: " + r.brain + " · " + r.model;
  $("hosted").textContent = "Hosted GAP until independently proven";
  await sealReceipt("mcp-discovery", { endpoint: r.endpoint, tools: r.tools.map(t => t.name), deniedTools: r.deniedTools });
  return r;
}
$("connectLocal").addEventListener("click", () => $("connectDialog").showModal());
$("cancelConnect").addEventListener("click", () => $("connectDialog").close());
$("connectForm").addEventListener("submit", async event => {
  event.preventDefault();
  const endpoint = $("connectEndpoint").value.trim();
  const token = $("connectToken").value;
  if (!$("connectConsent").checked) return;
  $("confirmConnect").disabled = true;
  $("connectResult").textContent = "Requesting optional loopback permission…";
  try {
    const granted = await chrome.permissions.request({ origins: ["http://127.0.0.1:18888/*", "http://localhost:18888/*"] });
    if (!granted) throw new Error("loopback_host_permission_denied");
    const result = await message("connect-local", { endpoint, token });
    $("connectToken").value = "";
    if (!result?.ok) throw new Error(result?.error || "local_mcp_handshake_failed");
    $("connectDialog").close();
    addBubble("system", "Authenticated own-MCP handshake: " + result.serverInfo.name + " · protocol " + result.protocolVersion);
    await refresh();
  } catch (error) {
    $("connectToken").value = "";
    $("connectResult").textContent = "Connection GAP: " + String(error?.message || error);
  } finally { $("confirmConnect").disabled = false; }
});
$("disconnectLocal").addEventListener("click", async () => {
  await message("disconnect-local");
  await chrome.permissions.remove({ origins: ["http://127.0.0.1:18888/*", "http://localhost:18888/*"] });
  $("connection").textContent = "Disconnected";
  addBubble("system", "Local MCP token cleared from browser-session storage and optional host permissions revoked.");
});
$("refresh").addEventListener("click", async () => {
  try { const r = await refresh(); addBubble("system", JSON.stringify(r, null, 2)); }
  catch (e) { $("connection").textContent = "MCP GAP"; addBubble("system", String(e)); }
});
$("settings").addEventListener("click", () => chrome.runtime.openOptionsPage());
$("bridgeStatus").addEventListener("click", async () => {
  const r = await message("mcp-tool", { name: "heavenzfire_status", args: {} });
  addBubble("system", JSON.stringify(r, null, 2), "Own MCP bridge status");
});
$("listFiles").addEventListener("click", async () => {
  const r = await message("mcp-tool", { name: "list_files", args: { path: $("listPath").value.trim() } });
  addBubble("system", JSON.stringify(r, null, 2), "Own MCP authorized-root file listing");
});
$("send").addEventListener("click", async () => {
  const prompt = $("prompt").value.trim(); if (!prompt) return;
  const memoryAllowed = !/\b(password|passphrase|secret|api[_ -]?key|access[_ -]?token|private key|child|minor|survivor|patient|medical record|self[- ]harm|suicid)\b/i.test(prompt);
  $("prompt").value = ""; addBubble("user", prompt); if (memoryAllowed) await saveMemory("user", prompt); else addBubble("system", "Memory skipped for this turn because the prompt matched a sensitive-data safeguard.");
  $("send").disabled = true;
  try {
    const r = await message("brain", { prompt, allowHosted: $("hostedConsent").checked });
    const rawResult = r?.result || r?.secondResult || r;
    const output = rawResult?.content?.map(x => x.text || "").join("\n") || rawResult?.text || JSON.stringify(rawResult);
    if (r?.route) { addBubble("system", "ROUTER " + r.route.status + " · " + (r.route.profile || r.route.taskClass) + " · RAM required " + (r.route.requiredMemoryMb ?? "unknown") + " MiB / measured " + (r.route.availableRamMb ?? "GAP") + " MiB"); await sealReceipt("routing-decision", { route:r.route, lane:r.lane, requestedModel:r.requestedModel || null, activeModel:r.activeModel || null, modelIdentity:r.modelIdentity || "GAP", hosted:r.hosted || "GAP" }); }
    if (r?.consensus) { addBubble("system", "CONSENSUS " + r.consensus.status + (r.consensus.reason ? " · " + r.consensus.reason : "")); await sealReceipt("consensus-decision", { status:r.consensus.status, quorum:r.consensus.quorum, voteCount:r.consensus.voteCount, similarity:r.consensus.similarity ?? null, similarityThreshold:r.consensus.similarityThreshold ?? 0.85, humanHandoff:r.humanHandoff === true }); }
    if (r?.takeWheel) await sealReceipt("take-the-wheel-decision", r.takeWheel);
    if (r?.ok) {
      lastAnswer = output; addBubble("assistant", output, r.lane + " · " + (r.model || r.provider || "named brain"));
      if (memoryAllowed) await saveMemory("assistant", output);
    } else {
      addBubble("system", "INFERENCE " + (r.lane || "GAP") + ": " + (r.error || JSON.stringify(r)));
      $("hosted").textContent = "Hosted GAP";
    }
    await sealReceipt("inference", { lane: r?.lane || "GAP", hosted: r?.hosted || "GAP", tool: r?.tool || null, model: r?.model || null, provider: r?.provider || null, promptLength: prompt.length, responseLength: output.length });
  } catch (e) { addBubble("system", "Inference GAP: " + String(e)); await sealReceipt("routing-decision", { status:"ERROR", error:String(e), hosted:"GAP" }); }
  finally { $("send").disabled = false; $("hostedConsent").checked = false; }
});
$("voiceIn").addEventListener("click", () => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { addBubble("system", "VOICE IN GAP: SpeechRecognition is not available in this Chrome build."); return; }
  recognition?.stop(); recognition = new SR(); recognition.lang = "en-US"; recognition.interimResults = false;
  recognition.onresult = event => { $("prompt").value = event.results[0][0].transcript; };
  recognition.onerror = event => addBubble("system", "Voice input GAP: " + event.error);
  recognition.start();
});
$("voiceOut").addEventListener("click", () => {
  if (!lastAnswer || !("speechSynthesis" in window)) { addBubble("system", "VOICE OUT GAP: no answer or speechSynthesis unavailable."); return; }
  window.speechSynthesis.cancel(); window.speechSynthesis.speak(new SpeechSynthesisUtterance(lastAnswer));
});
$("form").addEventListener("change", async () => {
  const form = $("form").value;
  await chrome.storage.local.set({ avatarFormReference: form });
  addBubble("system", "Embodiment reference changed to " + form + ". This is a registry/form reference only; no live body, voice identity, or persona claim is implied.");
});
$("kill").addEventListener("click", async () => {
  const data = await chrome.storage.local.get(["killSwitch"]);
  const enabled = !data.killSwitch;
  await message("kill", { enabled });
  $("kill").textContent = enabled ? "DISABLE KILL SWITCH" : "ENABLE KILL SWITCH";
  $("connection").textContent = enabled ? "KILL SWITCH ACTIVE" : "MCP not checked";
  addBubble("system", enabled ? "Human override active. All inference/tool calls blocked." : "Kill switch disabled by explicit local action.");
  await sealReceipt("kill-switch", { enabled });
});
$("memory").addEventListener("click", async () => {
  await pruneMemory();
  const data = await chrome.storage.local.get(["hf_memory"]);
  $("memoryList").textContent = JSON.stringify(data.hf_memory || [], null, 2);
  $("memoryPane").hidden = false;
});
$("closeMemory").addEventListener("click", () => $("memoryPane").hidden = true);
$("wipeMemory").addEventListener("click", async () => {
  await chrome.storage.local.remove(["hf_memory"]);
  $("memoryList").textContent = "Memory wiped from this extension's local storage.";
});
$("exportMemory").addEventListener("click", async () => {
  const data = await chrome.storage.local.get(["hf_memory"]);
  const blob = new Blob([JSON.stringify(data.hf_memory || [], null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = "heavenzfire-memory-export.json"; a.click(); URL.revokeObjectURL(url);
});
await pruneMemory();
await sealReceipt("launch", { manifestVersion: chrome.runtime.getManifest().version, mcp: "NOT_YET_VERIFIED", localInference: "NOT_YET_VERIFIED", hostedInference: "GAP", voiceIn: "browser-SpeechRecognition-if-available", voiceOut: "browser-speechSynthesis-if-available" });
