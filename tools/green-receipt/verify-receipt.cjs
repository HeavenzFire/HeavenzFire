'use strict';
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {verifyReceiptEnvelope}=require('./receipt-envelope.cjs');
const args=process.argv.slice(2),offline=args.includes('--offline'),positional=args.filter(x=>x!=='--offline');
const [receiptPath,publicPath]=positional;
if(!receiptPath||!publicPath)throw new Error('Usage: node verify-receipt.cjs <receipt.json> <receipt-public.pem> [--offline]');
const receipt=JSON.parse(fs.readFileSync(receiptPath,'utf8')),publicKey=fs.readFileSync(publicPath,'utf8');
function stable(v){if(Array.isArray(v))return '['+v.map(stable).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';return JSON.stringify(v);}
const p=receipt.payload;
if(receipt.algorithm!=='Ed25519'||!p||p.schema!=='heavenzfire.local-green-receipt.v1')throw new Error('Unsupported receipt schema or signature algorithm');
if(!/^[0-9a-f]{40}$/.test(p.commit||'')||!/^[0-9a-f]{40}$/.test(p.tree||''))throw new Error('Invalid commit or tree hash format');
if(!Array.isArray(p.testGroups)||p.testGroups.length===0||!p.totals)throw new Error('Missing test groups or aggregate counts');
const sum={tests:0,passed:0,failed:0};
for(const g of p.testGroups){
  if(!g.name||!Array.isArray(g.files)||g.files.length===0)throw new Error('Invalid test group metadata');
  for(const k of ['tests','passed','failed'])if(!Number.isSafeInteger(g[k])||g[k]<0)throw new Error('Invalid '+k+' count in '+g.name);
  if(g.tests<1||g.failed!==0||g.passed!==g.tests)throw new Error('Test gate not green or incomplete: '+g.name);
  sum.tests+=g.tests;sum.passed+=g.passed;sum.failed+=g.failed;
}
for(const k of ['tests','passed','failed'])if(!Number.isSafeInteger(p.totals[k])||p.totals[k]!==sum[k])throw new Error('Aggregate '+k+' does not match test groups');
if(p.secretScan?.status!=='passed')throw new Error('Secret scan is not marked passed');

const bytes=Buffer.from(stable(p)),sig=Buffer.from(receipt.signature||'','base64');
const signatureVerified=crypto.verify(null,bytes,publicKey,sig);
const altered=Buffer.from(bytes);if(altered.length===0)throw new Error('Empty signed payload');altered[altered.length-1]^=1;
const tamperRejected=!crypto.verify(null,altered,publicKey,sig);
const wrongPair=crypto.generateKeyPairSync('ed25519');
const wrongKeyRejected=!crypto.verify(null,bytes,wrongPair.publicKey,sig);
if(!signatureVerified||!tamperRejected||!wrongKeyRejected)throw new Error('Signature, tamper, or wrong-key verification gate failed');

const commitCheck=spawnSync('git',['cat-file','-e',p.commit+'^{commit}'],{encoding:'utf8'});
if(commitCheck.status!==0)throw new Error('Receipt commit is not present in this checkout');
const treeCheck=spawnSync('git',['rev-parse',p.commit+'^{tree}'],{encoding:'utf8'});
if(treeCheck.status!==0||treeCheck.stdout.trim()!==p.tree)throw new Error('Receipt tree hash does not match the signed commit');
const headCheck=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'});
if(headCheck.status!==0)throw new Error('Unable to resolve current checkout HEAD');
if(!p.envelope||p.envelope.commitSha!==p.commit||p.envelope.timestamp!==p.generatedAt)throw new Error('Receipt envelope does not bind to payload commit and timestamp');
const envelopeResult=verifyReceiptEnvelope(p.envelope,{
  expectedCommitSha:offline?headCheck.stdout.trim():p.commit,
  environment:p.environment,testGroups:p.testGroups,signatureVerified
});
if(!envelopeResult.valid)throw new Error('Receipt envelope validation failed: '+envelopeResult.reasons.join(','));
if(offline&&!envelopeResult.offlineEligible)throw new Error('Offline bypass denied: '+envelopeResult.reasons.join(','));

if(process.env.HF_AUDIT_LEDGER_PATH&&process.env.HF_AUDIT_PRIVATE_KEY_FILE&&process.env.HF_AUDIT_PUBLIC_KEY_FILE){
  const {createAuditLedger,createAuditIntegrations}=require('../../UnifiedField/LocalOrchestrator/audit-ledger.cjs');
  const ledger=createAuditLedger({filePath:path.resolve(process.env.HF_AUDIT_LEDGER_PATH),privateKey:fs.readFileSync(process.env.HF_AUDIT_PRIVATE_KEY_FILE,'utf8'),publicKey:fs.readFileSync(process.env.HF_AUDIT_PUBLIC_KEY_FILE,'utf8')});
  createAuditIntegrations(ledger,'green-receipt-verifier').receipt({receiptHash:crypto.createHash('sha256').update(fs.readFileSync(receiptPath)).digest('hex'),commit:p.commit,tree:p.tree,verification:offline?'offline-eligible':'verified'});
}
process.stdout.write(JSON.stringify({verified:signatureVerified,tamperRejected,wrongKeyRejected,treeVerified:true,commit:p.commit,tree:p.tree,totals:sum,offlineEligible:envelopeResult.offlineEligible,offlineReasons:envelopeResult.reasons})+'\n');
