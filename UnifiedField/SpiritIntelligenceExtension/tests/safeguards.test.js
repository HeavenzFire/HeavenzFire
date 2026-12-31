import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const worker=fs.readFileSync(path.join(root,"service-worker.js"),"utf8");
test("MCP tools expose only status and authorized-root listing as ordinary tools",()=>{assert.match(worker,/new Set\(\["heavenzfire_status","list_files"\]\)/);assert.doesNotMatch(worker,/"read_file"|"write_file"|"run_command"/);});
test("MCP endpoint is constrained to loopback port 18888",()=>{assert.match(worker,/u\.protocol!=="http:"/);assert.match(worker,/u\.port!=="18888"/);assert.match(worker,/\["127\.0\.0\.1","localhost","\[::1\]"\]/);});
test("hosted fallback requires disabled-by-default setting and per-turn opt-in",()=>{assert.match(worker,/hostedEnabled:false/);assert.match(worker,/allowHosted/);assert.match(worker,/s\.hostedEnabled!==true/);});

test("bearer key is sent only as an authorization header and held in session storage",()=>{assert.ok(worker.includes('"authorization":"Bearer "+token'));assert.match(worker,/chrome\.storage\.session\.set\(\{mcpBearerToken:token\}\)/);assert.match(worker,/chrome\.storage\.session\.remove\(\["mcpBearerToken"\]\)/);assert.doesNotMatch(worker,/chrome\.storage\.local\.set\(\{[^}]*mcpBearerToken/);});
test("connect handshake requires an MCP server identity before session persistence",()=>{assert.match(worker,/mcp_initialize_identity_missing/);assert.match(worker,/await init\(\);await chrome\.storage\.session\.set/);});
test("consent UI requests only the two explicit loopback origins",()=>{const html=fs.readFileSync(path.join(root,"sidepanel.html"),"utf8");const ui=fs.readFileSync(path.join(root,"sidepanel.js"),"utf8");assert.match(html,/id="connectDialog"/);assert.match(html,/id="connectConsent"/);assert.match(ui,/chrome\.permissions\.request\(\{ origins: \["http:\/\/127\.0\.0\.1:18888\/\*", "http:\/\/localhost:18888\/\*"\] \}\)/);});
