'use strict';
const crypto=require('node:crypto'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process'),root=path.resolve(__dirname,'../../..');
const groups=[
['Native Core',['UnifiedField/NativeCore/native-core.test.cjs']],
['Consensus',['UnifiedField/Consensus/consensus-engine.test.cjs']],
['Spirit Runtime',['UnifiedField/SpiritRuntime/spirit-runtime.test.cjs']],
['Mirror and capability parity',['UnifiedField/SpiritRuntime/mirror-advanced.test.cjs','UnifiedField/SpiritRuntime/capability-registry.test.cjs','UnifiedField/SpiritRuntime/dot-lease-coordinator.test.cjs']],
['Gemini swarm',['UnifiedField/SpiritRuntime/gemini-swarm.test.cjs']],
['Transactional storage',['UnifiedField/SpiritRuntime/durable-storage.test.cjs']],
['Slices A-D',['UnifiedField/SpiritRuntime/slices-a-d.test.cjs']]
];
function run(cmd,args){const r=spawnSync(cmd,args,{cwd:root,encoding:'utf8',maxBuffer:33554432});if(r.error)throw r.error;if(r.status!==0)throw new Error(cmd+' '+args.join(' ')+' exited '+r.status+'\n'+r.stdout+'\n'+r.stderr);return r.stdout||'';}
function git(args){return run('git',args).trim();}
function stable(v){if(Array.isArray(v))return '['+v.map(stable).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';return JSON.stringify(v);}
const results=[];
for(const [name,files] of groups){const output=run('node',['--test','--test-reporter=tap',...files]);const tests=Number((output.match(/^# tests (\d+)$/m)||[])[1]||0),passed=Number((output.match(/^# pass (\d+)$/m)||[])[1]||0),failed=Number((output.match(/^# fail (\d+)$/m)||[])[1]||0);if(!tests||failed!==0||passed!==tests)throw new Error(name+': incomplete or failing TAP summary');results.push({name,files,tests,passed,failed});}
const scan=spawnSync('git',['grep','-nE','(-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})','--','UnifiedField/SpiritRuntime'],{cwd:root,encoding:'utf8'});
if(scan.status===0)throw new Error('Secret-pattern scan matched:\n'+scan.stdout);if(scan.status!==1)throw new Error('Secret-pattern scan failed: '+scan.stderr);
const pair=crypto.generateKeyPairSync('ed25519');
const payload={schema:'heavenzfire.local-green-receipt.v1',commit:git(['rev-parse','HEAD']),tree:git(['rev-parse','HEAD^{tree}']),generatedAt:new Date().toISOString(),environment:{node:process.version,platform:process.platform,arch:process.arch,release:os.release(),cpuCount:os.cpus().length,ci:process.env.CI==='true',runner:process.env.RUNNER_NAME||null},testGroups:results,totals:results.reduce((a,x)=>({tests:a.tests+x.tests,passed:a.passed+x.passed,failed:a.failed+x.failed}),{tests:0,passed:0,failed:0}),secretScan:{status:'passed',patterns:['private-key PEM','GitHub token','AWS access key']}};
const bytes=Buffer.from(stable(payload)),signature=crypto.sign(null,bytes,pair.privateKey),verified=crypto.verify(null,bytes,pair.publicKey,signature),altered=Buffer.from(bytes);altered[altered.length-1]^=1;const tamperRejected=!crypto.verify(null,altered,pair.publicKey,signature);
if(!verified||!tamperRejected)throw new Error('Ed25519 verification or tamper rejection failed');
const out=path.join(root,'artifacts','green-receipt');fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify({payload,signature:signature.toString('base64'),algorithm:'Ed25519'},null,2)+'\n');
fs.writeFileSync(path.join(out,'receipt-public.pem'),pair.publicKey.export({type:'spki',format:'pem'}));
const receiptSha256=crypto.createHash('sha256').update(fs.readFileSync(path.join(out,'receipt.json'))).digest('hex');
fs.writeFileSync(path.join(out,'receipt-verification.json'),JSON.stringify({verified,tamperRejected,receiptSha256},null,2)+'\n');
process.stdout.write(JSON.stringify({commit:payload.commit,tree:payload.tree,totals:payload.totals,verified,tamperRejected,receiptSha256})+'\n');
