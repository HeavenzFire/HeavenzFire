import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const sources = [
  "UnifiedField/registry/registry.mjs",
  "UnifiedField/AgentHive/online/swarm16.mjs",
  "services/sovereign-pilot/claims-guard.mjs",
  "labs/tesla_mesh/emulator.py",
  "war_spending_audit/core.py",
  "war_spending_audit/signals.py",
  "war_spending_audit/sunset.py"
];
const forbidden = [
  /\bfetch\s*\(/i, /\bXMLHttpRequest\b/i, /\bWebSocket\b/i, /\bEventSource\b/i,
  /\bsendBeacon\s*\(/i, /\brequests\.(?:get|post|put|delete)\s*\(/i,
  /\burllib\.request\b/i, /\bsocket\.create_connection\b/i,
  /\baxios\.(?:get|post|put|delete)\s*\(/i
];
test("self-hosted and static modules contain no known outbound client primitives", async () => {
  for (const path of sources) {
    const content = await readFile(new URL("../../" + path, import.meta.url), "utf8");
    for (const pattern of forbidden) assert.equal(pattern.test(content), false, path + " matched " + pattern);
  }
});
