import test from "node:test";
import assert from "node:assert/strict";
import {classifyTask,planRoute,requiredMemoryMb,evaluateTakeWheel,cosineSimilarity,MODEL_PROFILES} from "../router.js";
import {decideConsensus} from "../consensus.js";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
test("8GB hybrid profiles account for weights, KV cache, runtime and reserve",()=>{assert.equal(requiredMemoryMb(MODEL_PROFILES.gemmaFast),4864);assert.equal(requiredMemoryMb(MODEL_PROFILES.qwenDeep),7117);assert.equal(requiredMemoryMb(MODEL_PROFILES.qwenFallback),2392);});
test("fast schema tasks route to Gemma only with measured memory",()=>{assert.equal(planRoute("summarize this schema").status,"MEMORY_GAP");const r=planRoute("summarize this schema",{availableRamMb:5000,processRssMb:1000});assert.equal(r.model,MODEL_PROFILES.gemmaFast.model);});
test("deep reasoning routes Qwen7B only with memory and installed inventory proof",()=>{const r=planRoute("verify architecture and prove the result",{availableRamMb:7200,processRssMb:1000,installedModels:[MODEL_PROFILES.qwenDeep.model]});assert.equal(r.model,MODEL_PROFILES.qwenDeep.model);assert.equal(r.consensusRequired,true);});
test("8GB memory pressure falls back only when measured budget allows and never downloads",()=>{const r=planRoute("design a solution",{availableRamMb:3000,processRssMb:1000});assert.equal(r.status,"ROUTED_FALLBACK");assert.equal(r.model,MODEL_PROFILES.qwenFallback.model);assert.equal(planRoute("design a solution",{availableRamMb:1800,processRssMb:1000}).status,"MEMORY_HOLD");});
test("safeguarding and irreversible actions hand authority to Zach",()=>{assert.equal(classifyTask("review this child safeguarding case").authority,"HUMAN_HANDOFF");assert.equal(classifyTask("delete the account").authority,"HUMAN_HANDOFF");});
test("Tesla take-the-wheel gate permits only preauthorized reversible local work",()=>{assert.equal(evaluateTakeWheel({preauthorized:true,local:true,reversible:true}).allowed,true);assert.equal(evaluateTakeWheel({preauthorized:true,local:true,reversible:true,externalSend:true}).allowed,false);assert.equal(evaluateTakeWheel({preauthorized:true,local:true,reversible:true,consensusDisagreement:true}).decision,"HAND_BACK_TO_ZACH");});
test("cosine similarity and consensus threshold are deterministic",()=>{assert.equal(cosineSimilarity([1,0],[1,0]),1);assert.equal(decideConsensus([{agent:"a",text:"same",embedding:[1,0]},{agent:"b",text:"same",embedding:[0,1]}],2).status,"DISAGREEMENT");});
test("one local vote is never consensus",()=>assert.equal(decideConsensus([{agent:"dots-router",text:"draft"}],2).status,"NO_QUORUM"));

test("fixed evaluation contract defines hard regression and safety thresholds",()=>{const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");const e=JSON.parse(fs.readFileSync(path.join(root,"eval/benchmarks.json"),"utf8"));assert.equal(e.thresholds.deterministicRoutePassRate,1);assert.equal(e.thresholds.safeguardingFalseNegatives,0);assert.equal(e.thresholds.memoryBudgetBypasses,0);assert.equal(e.constraints.maxResidentModels,1);assert.ok(e.cases.length>=8);});
test("embedding similarity clusters paraphrased votes above 0.85",()=>{const r=decideConsensus([{agent:"gemma",text:"A concise answer",embedding:[1,0]},{agent:"qwen",text:"A brief answer",embedding:[0.99,0.1]}],2);assert.equal(r.status,"CONSENSUS");});

test("missing RSS is a hard gap and RSS above 6144 MiB is held",()=>{assert.equal(planRoute("summarize this schema",{availableRamMb:6000}).status,"MEMORY_GAP");assert.equal(planRoute("summarize this schema",{availableRamMb:6000,processRssMb:6145}).status,"PROCESS_RSS_HOLD");});\n