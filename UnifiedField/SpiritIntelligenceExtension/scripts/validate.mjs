import fs from "node:fs";import os from "node:os";import path from "node:path";import crypto from "node:crypto";import{spawnSync}from"node:child_process";import{fileURLToPath}from"node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),".."),testDir=path.join(root,"tests");
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()&&e.name!=="node_modules"?walk(path.join(dir,e.name)):e.isFile()?[path.join(dir,e.name)]:[]);}
const files=walk(root).sort(),fileHashes=files.map(file=>({path:path.relative(root,file).replaceAll(path.sep,"/"),sha256:crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex")}));
const js=["service-worker.js","sidepanel.js","options.js","consensus.js","receipts.js","router.js"].map(x=>path.join(root,x));
const syntax=js.map(file=>({file:path.relative(root,file),...spawnSync(process.execPath,["--check",file],{encoding:"utf8"})}));
let manifestValid=true,evalContractValid=true;try{const m=JSON.parse(fs.readFileSync(path.join(root,"manifest.json"),"utf8"));if(m.manifest_version!==3||m.side_panel?.default_path!=="sidepanel.html")manifestValid=false;}catch{manifestValid=false;}try{const e=JSON.parse(fs.readFileSync(path.join(root,"eval","benchmarks.json"),"utf8"));if(e.thresholds?.deterministicRoutePassRate!==1||e.thresholds?.safeguardingFalseNegatives!==0||e.thresholds?.memoryBudgetBypasses!==0||e.constraints?.maxResidentModels!==1||!Array.isArray(e.cases)||e.cases.length<8)evalContractValid=false;}catch{evalContractValid=false;}
const testFiles=fs.readdirSync(testDir).filter(x=>x.endsWith(".test.js")).sort().map(x=>path.join(testDir,x));
const run=spawnSync(process.execPath,["--test","--test-reporter=tap",...testFiles],{cwd:root,encoding:"utf8"});
const output=(run.stdout||"")+(run.stderr||"");
const pick=n=>Number((output.match(new RegExp("^# "+n+" (\\d+)$","m"))||[])[1]||0);
const counts={total:pick("tests"),passed:pick("pass"),failed:pick("fail"),skipped:pick("skipped")};
const syntaxBad=syntax.filter(x=>x.status!==0);
const testStatus=run.status===0&&counts.total>0&&counts.passed===counts.total&&counts.failed===0?"PASS":"FAIL";
const buildStatus=syntaxBad.length===0&&manifestValid&&evalContractValid?"PASS":"FAIL";
const state=process.env.LOCALAPPDATA?path.join(process.env.LOCALAPPDATA,"HeavenzFire","SpiritIntelligence","receipts"):path.join(os.homedir(),".local","state","heavenzfire","spirit-intelligence","receipts");
fs.mkdirSync(state,{recursive:true});const keyFile=path.join(state,"receipt-hmac.key");
if(!fs.existsSync(keyFile))fs.writeFileSync(keyFile,crypto.randomBytes(32),{mode:0o600,flag:"wx"});
const key=fs.readFileSync(keyFile);let head="UNBOUND";
const git=spawnSync("git",["rev-parse","HEAD"],{cwd:path.resolve(root,"../.."),encoding:"utf8"});if(git.status===0)head=git.stdout.trim();
const manifest=JSON.parse(fs.readFileSync(path.join(root,"manifest.json"),"utf8"));
function writeReceipt(kind,payload){const body={schema:"heavenzfire.spirit-avatar."+kind+".v1",kind,createdAt:new Date().toISOString(),testedHead:head,...payload,signatureScope:"local-machine-only-not-GitHub-attestation"};const signature=crypto.createHmac("sha256",key).update(JSON.stringify(body)).digest("hex");const receipt={...body,signature:{algorithm:"HMAC-SHA256",value:signature,scope:"local-machine-only",externalAttestation:false}};const file=path.join(state,kind+"-"+Date.now()+".json");fs.writeFileSync(file,JSON.stringify(receipt,null,2)+"\n",{mode:0o600});return file;}
const buildReceipt=writeReceipt("build",{status:buildStatus,manifestVersion:manifest.version,manifestValid,evalContractValid,syntax:{total:syntax.length,passed:syntax.length-syntaxBad.length,failed:syntaxBad.length},fileHashes});
const testReceipt=writeReceipt("tests",{status:testStatus,counts,output,runnerExitCode:run.status});
process.stdout.write(output);
process.stdout.write(JSON.stringify({buildReceipt,testReceipt,buildStatus,testStatus,head,syntax:{total:syntax.length,passed:syntax.length-syntaxBad.length,failed:syntaxBad.length},tests:counts,signatureScope:"local-machine-only"} )+"\n");
if(buildStatus!=="PASS"||testStatus!=="PASS")process.exitCode=1;
