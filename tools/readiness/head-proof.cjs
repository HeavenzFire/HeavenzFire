'use strict';
// Cascade proof v1 contains 120 shard receipts across six waves.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');

function sha256(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function canonical(value) {
  if (Array.isArray(value)) return '['+value.map(canonical).join(',')+']';
  if (value && typeof value === 'object') return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}';
  return JSON.stringify(value);
}
function verifySignedDocument(document) {
  if (!document || !document.signing || document.signing.algorithm !== 'Ed25519') return false;
  const {signing,...body} = document;
  try { return crypto.verify(null,Buffer.from(canonical(body)),signing.publicKey,Buffer.from(signing.signature,'base64')); }
  catch { return false; }
}
function verifyLaunchArtifacts(receiptPath) {
  const dir = path.dirname(receiptPath);
  const payload = fs.readFileSync(receiptPath);
  const signature = fs.readFileSync(path.join(dir,'receipt.sig'),'utf8').trim();
  const publicKey = fs.readFileSync(path.join(dir,'receipt-public-key.pem'),'utf8');
  let summarySignatureVerified = false;
  try { summarySignatureVerified = crypto.verify(null,payload,publicKey,Buffer.from(signature,'base64')); } catch {}
  const lines = fs.readFileSync(path.join(dir,'worker-receipts.jsonl'),'utf8').split(/\r?\n/).filter(Boolean);
  let verifiedWorkerReceiptCount = 0;
  for (const line of lines) {
    try {
      const receipt = JSON.parse(line);
      const {signature:workerSignature,publicKey:workerKey,...body} = receipt;
      if (typeof workerSignature !== 'string' || typeof workerKey !== 'string') continue;
      const key = crypto.createPublicKey({key:Buffer.from(workerKey,'base64'),type:'spki',format:'der'});
      if (crypto.verify(null,Buffer.from(JSON.stringify(body)),key,Buffer.from(workerSignature,'base64'))) verifiedWorkerReceiptCount++;
    } catch {}
  }
  return {
    summarySignatureVerified,
    workerReceiptsVerified: lines.length === 10000 && verifiedWorkerReceiptCount === 10000,
    workerReceiptCount:lines.length,
    verifiedWorkerReceiptCount
  };
}
function evaluate({headSha,gitHead,launch,inference,cascade}) {
  const commitBinding = /^[0-9a-f]{40}$/.test(headSha || '') && headSha === gitHead;
  const launchMetrics = launch && launch.metrics || {};
  const launchSignature = launch && launch.verification || {};
  const launchPass = !!launch && launch.schema === 'heavenzfire.forked-dot-entrypoint-receipt.v1' &&
    launch.invocation && launch.invocation.workers === 256 && launch.invocation.dots === 10000 &&
    launchMetrics.completed === 10000 && launchMetrics.uniqueReceipts === 10000 &&
    launchMetrics.verifiedReceipts === 10000 && launchMetrics.exactlyOnce === true &&
    launchMetrics.distinctPids >= 256 && launchMetrics.peakLiveWorkers >= 256 &&
    launchSignature.summarySignatureVerified === true && launchSignature.workerReceiptsVerified === true &&
    launchSignature.workerReceiptCount === 10000 && launchSignature.verifiedWorkerReceiptCount === 10000;
  const killRestart = launchMetrics.killCount === 128 && launchMetrics.recoveries === 128 &&
    launchMetrics.errors === 0 && launchMetrics.staleResultMessages === 0;
  const live = inference && inference.liveInference;
  const inferencePass = !!inference && inference.schema === 'heavenzfire.inference-receipt.v1' &&
    inference.status === 'PASS' && inference.counts &&
    Number.isSafeInteger(inference.counts.actualInference) && inference.counts.actualInference >= 0 &&
    inference.counts.actualInference === inference.counts.liveInference &&
    inference.counts.suppliedResult === 2 && inference.counts.inferenceEvents === 2 &&
    inference.counts.dotAssignments === 200 && inference.counts.modelPulls === 0 &&
    inference.counts.externalNetworkCalls === 0 && inference.counts.spendUsd === 0 &&
    Array.isArray(inference.sampledDotIds) && inference.sampledDotIds.length === 100 &&
    Array.isArray(inference.assignments) && inference.assignments.length === 200 &&
    Array.isArray(inference.events) && inference.events.length === 2 &&
    inference.ledgerValid === true && inference.failClosed === true && verifySignedDocument(inference);
  const inferenceThroughput = !!live &&
    live.schema === 'heavenzfire.live-inference-throughput.v1' && live.status === 'MEASURED' &&
    live.verified === true && Number.isSafeInteger(live.count) && live.count > 0 &&
    Number.isFinite(live.requestsPerSecond) && live.requestsPerSecond > 0 &&
    Number.isSafeInteger(live.measurementDurationMs) && live.measurementDurationMs > 0 &&
    typeof live.runtime === 'string' && live.runtime.length > 0 &&
    typeof live.modelId === 'string' && live.modelId.length > 0 &&
    /^[a-f0-9]{64}$/.test(live.receiptSha256 || '') &&
    inference.modelAvailable === true && inference.counts.actualInference === live.count;
  const cascadePass = !!cascade && cascade.schema === 'heavenzfire.cascade-proof.v1' && cascade.commitSha === gitHead && cascade.agentsCompleted === 10000 && cascade.uniqueAgents === 10000 && cascade.waves === 6 && cascade.shards === 120 && cascade.allCompleted === true && cascade.signing && cascade.signing.algorithm === 'Ed25519' && cascade.signing.verified === true && (() => { try { const {signing,...body}=cascade; return crypto.verify(null,Buffer.from(canonical(body)),signing.publicKey,Buffer.from(signing.signature,'base64')); } catch { return false; } })();
  const evidenceSignatures = launchSignature.summarySignatureVerified === true &&
    launchSignature.workerReceiptsVerified === true && inferencePass;
  const gates = {launch:launchPass,killRestart,inference:inferencePass,inferenceThroughput,cascade:cascadePass,commitBinding,signature:evidenceSignatures};
  return {gates,readiness:Object.values(gates).every(Boolean)?'PASS':'HOLD'};
}
function signEnvelope(unsigned) {
  const {publicKey,privateKey} = crypto.generateKeyPairSync('ed25519');
  const payload = Buffer.from(canonical(unsigned));
  const signature = crypto.sign(null,payload,privateKey).toString('base64');
  const publicKeyPem = publicKey.export({type:'spki',format:'pem'}).toString();
  const verified = crypto.verify(null,payload,publicKey,Buffer.from(signature,'base64'));
  return {...unsigned,signing:{algorithm:'Ed25519',publicKey:publicKeyPem,signature,verified}};
}
function main() {
  const root = path.resolve(process.env.GITHUB_WORKSPACE || process.cwd());
  const out = path.resolve(process.env.HF_HEAD_PROOF_DIR || path.join(root,'artifacts','head-proof'));
  const headSha = process.env.GITHUB_SHA || '';
  const gitHead = execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  const launchPath = path.join(process.env.HF_LAUNCH_PROOF_DIR || path.join(root,'artifacts','launch-10k'),'receipt.json');
  const inferencePath = path.join(out,'inference-receipt.json');
  const launch = JSON.parse(fs.readFileSync(launchPath,'utf8'));
  launch.verification = verifyLaunchArtifacts(launchPath);
  const inference = JSON.parse(fs.readFileSync(inferencePath,'utf8'));
  const cascadePath = path.resolve(process.env.HF_CASCADE_PROOF_FILE || path.join(root,'artifacts','cascade-proof.json'));
  const cascade = JSON.parse(fs.readFileSync(cascadePath,'utf8'));
  const evaluated = evaluate({headSha,gitHead,launch,inference,cascade});
  const unsigned = {
    schema:'heavenzfire.head-proof-envelope.v1',commitSha:gitHead,generatedAt:new Date().toISOString(),
    readiness:evaluated.readiness,gates:evaluated.gates,
    evidence:{
      launch:{receiptSha256:sha256(fs.readFileSync(launchPath)),metrics:launch.metrics,verification:launch.verification},
      inference:{receiptSha256:sha256(fs.readFileSync(inferencePath)),actualInference:inference.counts.actualInference,suppliedResult:inference.counts.suppliedResult,modelAvailable:inference.modelAvailable,liveInference:inference.liveInference,failClosed:inference.failClosed},
      cascade:{proofSha256:sha256(fs.readFileSync(cascadePath)),agentsCompleted:cascade.agentsCompleted,uniqueAgents:cascade.uniqueAgents,shards:cascade.shards},
      requestedHeadSha:headSha
    }
  };
  const envelope = signEnvelope(unsigned);
  envelope.gates.signature = envelope.signing.verified && verifySignedDocument(envelope);
  envelope.readiness = Object.values(envelope.gates).every(Boolean) ? 'PASS' : 'HOLD';
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'head-proof-envelope.json'),JSON.stringify(envelope,null,2)+'\n',{mode:0o600});
  process.stdout.write(JSON.stringify({readiness:envelope.readiness,commitSha:envelope.commitSha,gates:envelope.gates,artifact:path.join(out,'head-proof-envelope.json')})+'\n');
  if (envelope.readiness !== 'PASS') process.exitCode=2;
}
if (require.main === module) { try { main(); } catch(error) { process.stderr.write(String(error && error.message || error)+'\n'); process.exitCode=1; } }
module.exports = {evaluate,signEnvelope,verifySignedDocument,verifyLaunchArtifacts,canonical};
