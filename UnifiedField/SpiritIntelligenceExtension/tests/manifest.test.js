import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const root=path.resolve(import.meta.dirname,"..");
const manifest=JSON.parse(fs.readFileSync(path.join(root,"manifest.json"),"utf8"));
test("Manifest V3 side panel and service worker are declared",()=>{assert.equal(manifest.manifest_version,3);assert.equal(manifest.side_panel.default_path,"sidepanel.html");assert.equal(manifest.background.service_worker,"service-worker.js");});
test("permissions remain least privilege",()=>{assert.deepEqual([...manifest.permissions].sort(),["sidePanel","storage"]);assert.equal("host_permissions" in manifest,false);assert.deepEqual(manifest.optional_host_permissions,["http://127.0.0.1:18888/*","http://localhost:18888/*"]);assert.equal("content_scripts" in manifest,false);});
test("all referenced extension files exist",()=>{for(const f of ["sidepanel.html","sidepanel.js","sidepanel.css","service-worker.js","options.html","options.js","consensus.js","receipts.js","router.js"])assert.equal(fs.existsSync(path.join(root,f)),true,f);});

test("hybrid evaluation manifest is bundled",()=>{const e=JSON.parse(fs.readFileSync(path.join(root,"eval/benchmarks.json"),"utf8"));assert.equal(e.constraints.maxResidentModels,1);assert.equal(e.thresholds.embeddingCosineMinimum,0.85);});

test("loopback host access is optional and requires an explicit user gesture",()=>{assert.equal("host_permissions" in manifest,false);assert.deepEqual(manifest.optional_host_permissions,["http://127.0.0.1:18888/*","http://localhost:18888/*"]);});
test("example MCP config contains no bearer credential",()=>{const c=JSON.parse(fs.readFileSync(path.join(root,"mcp.example.json"),"utf8"));assert.equal(c.endpoint,"http://127.0.0.1:18888/mcp");assert.equal(c.authentication.token_env,"HF_MCP_TOKEN");assert.equal(c.authentication.token_value,null);});
