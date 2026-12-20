#!/usr/bin/env node
'use strict';
const readline=require('node:readline');
const {importRegistry}=require('./src/registry.cjs');
const {createEquationHarness}=require('./src/equations.cjs');
const {createCouncilBus}=require('./src/bus.cjs');
const {buildManifest}=require('./src/github-sync.cjs');
const tools=[
{name:'registry_import',description:'Import and validate AI registry JSON or CSV with dedupe, conflicts and dry-run diff.',inputSchema:{type:'object',properties:{input:{type:['string','object','array']},format:{type:'string',enum:['json','csv']},existing:{type:'array'},dryRun:{type:'boolean'}},required:['input']}},
{name:'equation_register_verify',description:'Append an AI Studio equation to an append-only JSONL log and run safe dimensions, limits and numeric checks. No eval.',inputSchema:{type:'object',properties:{equation:{type:'object'},logPath:{type:'string'}},required:['equation','logPath']}},
{name:'council_bus_publish',description:'Publish a message envelope through recipient handlers with ack, bounded retry and dead-letter reporting.',inputSchema:{type:'object',properties:{envelope:{type:'object'},handlers:{type:'object'},maxAttempts:{type:'integer'}},required:['envelope']}},
{name:'github_sync_plan',description:'Create a SHA-256 sync manifest for a feature branch. Always dry-run; refuses main/master, merge and force-push.',inputSchema:{type:'object',properties:{root:{type:'string'},files:{type:'array',items:{type:'string'}},branch:{type:'string'},baseBranch:{type:'string'},merge:{type:'boolean'},force:{type:'boolean'}},required:['root','files','branch']}}
];
async function call(name,a){switch(name){case'registry_import':return importRegistry({input:a.input,format:a.format||'json',existing:a.existing||[],dryRun:a.dryRun!==false});case'equation_register_verify':return createEquationHarness({logPath:a.logPath}).register(a.equation);case'council_bus_publish':{const b=createCouncilBus({handlers:a.handlers||{},maxAttempts:a.maxAttempts||3});const r=await b.publish(a.envelope);return{...r,dead_letters:b.deadLetters(),health:b.health()};}case'github_sync_plan':return buildManifest({...a,dryRun:true});default:throw Error('unknown tool: '+name);}}
function send(x){process.stdout.write(JSON.stringify(x)+'\n');}
const rl=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
rl.on('line',async line=>{if(!line.trim())return;let m;try{m=JSON.parse(line);}catch{send({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}});return;}if(m.method==='notifications/initialized')return;if(m.method==='initialize'){send({jsonrpc:'2.0',id:m.id,result:{protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'heavenzfire-ai-registry-bus',version:'0.1.0'}}});return;}if(m.method==='ping'){send({jsonrpc:'2.0',id:m.id,result:{}});return;}if(m.method==='tools/list'){send({jsonrpc:'2.0',id:m.id,result:{tools}});return;}if(m.method==='tools/call'){try{const result=await call(m.params.name,m.params.arguments||{});send({jsonrpc:'2.0',id:m.id,result:{content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result,isError:false}});}catch(x){send({jsonrpc:'2.0',id:m.id,result:{content:[{type:'text',text:x.message}],isError:true}});}return;}if(m.id!==undefined)send({jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'Method not found'}});});
