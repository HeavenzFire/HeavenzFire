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
function evaluate({headSha,gitHead,gitTree,launch,inference,liveInference,cascade}) {
  const commitBinding = /^[0-9a-f]{40}$/.test(headSha || '') && headSha === gitHead && /^[0-9a-f]{40}$/.test(gitTree || '');
  const launchMetrics = launch && launch.metrics || {};
  const launchSignature = launch && launch.verification || {};
  const launchPass = !!launch && launch.schema === 'heavenzfire.forked-dot-entrypoint-receipt.v1' && launch.executionKind === 'forked-os-process-dots-no-model-inference' &&
    launch.invocation && launch.invocation.workers === 256 && launch.invocation.dots === 10000 &&
    launchMetrics.completed === 10000 && launchMetrics.uniqueReceipts === 10000 &&
    launchMetrics.verifiedReceipts === 10000 && launchMetrics.exactlyOnce === true &&
    launchMetrics.distinctPids >= 256 && launchMetrics.peakLiveWorkers >= 256 &&
    launchSignature.summarySignatureVerified === true && launchSignature.workerReceiptsVerified === true &&
    launchSignature.workerReceiptCount === 10000 && launchSignature.verifiedWorkerReceiptCount === 10000;
  const killRestart = launchMetrics.killCount === 128 && launchMetrics.recoveries === 128 &&
    launchMetrics.errors === 0 && launchMetrics.staleResultMessages === 0;
  const suppliedPass = !!inference && inference.schema === 'heavenzfire.inference-receipt.v1' &&
    inference.status === 'HOLD' && inference.verificationStatus === 'PASS' &&
    inference.counts && inference.counts.actualInference === 0 && inference.counts.liveInference === 0 &&
    inference.counts.suppliedResult === 2 && inference.counts.inferenceEvents === 2 &&
    inference.counts.dotAssignments === 200 && inference.counts.modelPulls === 0 &&
    inference.counts.externalNetworkCalls === 0 && inference.counts.spendUsd === 0 &&
    inference.inferenceThroughput && inference.inferenceThroughput.live.events === 0 &&
    inference.inferenceThroughput.live.eventsPerSecond === null && inference.inferenceThroughput.live.status === 'GAP' &&
    inference.inferenceThroughput.supplied.events === 2 && inference.inferenceThroughput.supplied.assignments === 200 &&
    inference.inferenceThroughput.supplied.status === 'SUPPLIED_ONLY' &&
    Array.isArray(inference.sampledDotIds) && inference.sampledDotIds.length === 100 &&
    Array.isArray(inference.assignments) && inference.assignments.length === 200 &&
    Array.isArray(inference.events) && inference.events.length === 2 &&
    inference.ledgerValid === true && inference.failClosed === true && verifySignedDocument(inference);
  const throughputPass = !!liveInference && liveInference.schema === 'heavenzfire.live-inference-throughput.v1' &&
    liveInference.status === 'PASS' && liveInference.liveInferenceCount === 1 &&
    liveInference.suppliedResultCount === 0 && liveInference.source === 'local-engine' &&
    liveInference.sourceCommitSha === gitHead && liveInference.sourceTreeSha === gitTree && liveInference.requestedTokenCount === 100 &&
    typeof liveInference.modelId === 'string' && liveInference.modelId.length > 0 &&
    Number.isFinite(liveInference.latencyMs) && liveInference.latencyMs > 0 &&
    Number.isFinite(liveInference.requestLatencyMs) && liveInference.requestLatencyMs > 0 &&
    Number.isSafeInteger(liveInference.tokenCount) && liveInference.tokenCount === 100 &&
    Number.isFinite(liveInference.tokensPerSecond) && liveInference.tokensPerSecond > 0 &&
    /^[a-f0-9]{64}$/.test(liveInference.inputSha256 || '') &&
    /^[a-f0-9]{64}$/.test(liveInference.outputSha256 || '') &&
    liveInference.modelPulls === 0 && liveInference.externalNetworkCalls === 0 &&
    liveInference.spendUsd === 0 && verifySignedDocument(liveInference);
  // v2 validates the 120 logical shard records. It is deliberately NOT agent-execution evidence.
  // Independent worker lifecycle is established separately by the signed forked-process launch receipt.
  const cascadePass = !!cascade && cascade.schema === 'heavenzfire.cascade-proof.v2' &&
    cascade.status === 'PASS' && cascade.commitSha === gitHead &&
    cascade.expectedLogicalRecords === 10000 && cascade.logicalRecordsValidated === 10000 &&
    cascade.uniqueLogicalRecords === 10000 && cascade.waves === 6 && cascade.shards === 120 &&
    cascade.expectedShards === 120 && cascade.allRecordsValid === true &&
    Array.isArray(cascade.missingShards) && cascade.missingShards.length === 0 &&
    Array.isArray(cascade.invalidShards) && cascade.invalidShards.length === 0 &&
    Array.isArray(cascade.invalidAgents) && cascade.invalidAgents.length === 0 &&
    cascade.executionKind === 'logical_shard_file_audit_not_agent_execution' &&
    cascade.independentWorkerExecutionVerified === false && cascade.liveModelInference === false &&
    cascade.signing && cascade.signing.algorithm === 'Ed25519' && cascade.signing.verified === true &&
    (() => { try { const {signing,...body}=cascade; return crypto.verify(null,Buffer.from(canonical(body)),signing.publicKey,Buffer.from(signing.signature,'base64')); } catch { return false; } })();
  const evidenceSignatures = launchSignature.summarySignatureVerified === true &&
    launchSignature.workerReceiptsVerified === true && suppliedPass && !!liveInference && verifySignedDocument(liveInference) && verifySignedDocument(cascade);
  // A logical shard-file audit is not proof that the 10,000 records were independently executed workers.
  const swarmLifecycle = launchPass && killRestart && cascadePass &&
    cascade.independentWorkerExecutionVerified === true && cascade.executionKind === 'independent_worker_execution' &&
    commitBinding && launchSignature.summarySignatureVerified === true &&
    launchSignature.workerReceiptsVerified === true && verifySignedDocument(cascade);
  const gates = {launch:launchPass,killRestart,suppliedResults:suppliedPass,
    inferenceThroughput:throughputPass,swarmLifecycle,cascade:cascadePass,commitBinding,signature:evidenceSignatures};
  const verificationStatus = launchPass && killRestart && suppliedPass && throughputPass && cascadePass &&
    commitBinding && evidenceSignatures && swarmLifecycle ? 'PASS' : 'HOLD';
  return {gates,verificationStatus,readiness:Object.values(gates).every(Boolean)?'PASS':'HOLD'};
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
  const gitTree = execFileSync('git',['rev-parse','HEAD^{tree}'],{cwd:root,encoding:'utf8'}).trim();
  const launchPath = path.join(process.env.HF_LAUNCH_PROOF_DIR || path.join(root,'artifacts','launch-10k'),'receipt.json');
  const inferencePath = path.join(out,'inference-receipt.json');
  const launch = JSON.parse(fs.readFileSync(launchPath,'utf8'));
  launch.verification = verifyLaunchArtifacts(launchPath);
  const inference = JSON.parse(fs.readFileSync(inferencePath,'utf8'));
  const liveInferencePath = path.join(out,'live-inference-receipt.json');
  const liveInference = JSON.parse(fs.readFileSync(liveInferencePath,'utf8'));
  const cascadePath = path.resolve(process.env.HF_CASCADE_PROOF_FILE || path.join(root,'artifacts','cascade-proof.json'));
  const cascade = JSON.parse(fs.readFileSync(cascadePath,'utf8'));
  const evaluated = evaluate({headSha,gitHead,gitTree,launch,inference,liveInference,cascade});
  const unsigned = {
    schema:'heavenzfire.head-proof-envelope.v1',commitSha:gitHead,generatedAt:new Date().toISOString(),
    readiness:evaluated.readiness,verificationStatus:evaluated.verificationStatus,gates:evaluated.gates,
    evidence:{
      launch:{receiptSha256:sha256(fs.readFileSync(launchPath)),metrics:launch.metrics,verification:launch.verification},
      inference:{receiptSha256:sha256(fs.readFileSync(inferencePath)),actualInference:inference.counts.actualInference,suppliedResult:inference.counts.suppliedResult,failClosed:inference.failClosed},
      liveInference:{receiptSha256:sha256(fs.readFileSync(liveInferencePath)),status:liveInference.status,sourceCommitSha:liveInference.sourceCommitSha,sourceTreeSha:liveInference.sourceTreeSha,liveInferenceCount:liveInference.liveInferenceCount,suppliedResultCount:liveInference.suppliedResultCount,requestedTokenCount:liveInference.requestedTokenCount,modelId:liveInference.modelId,latencyMs:liveInference.latencyMs,requestLatencyMs:liveInference.requestLatencyMs,tokenCount:liveInference.tokenCount,tokensPerSecond:liveInference.tokensPerSecond},
      cascade:{proofSha256:sha256(fs.readFileSync(cascadePath)),schema:cascade.schema,status:cascade.status,logicalRecordsValidated:cascade.logicalRecordsValidated,uniqueLogicalRecords:cascade.uniqueLogicalRecords,waves:cascade.waves,shards:cascade.shards,executionKind:cascade.executionKind,independentWorkerExecutionVerified:cascade.independentWorkerExecutionVerified},
      requestedHeadSha:headSha
    }
  };
  const envelope = signEnvelope(unsigned);
  if (!envelope.signing.verified || !verifySignedDocument(envelope)) throw new Error('head_proof_envelope_signature_invalid');
  envelope.verificationStatus = envelope.gates.launch && envelope.gates.killRestart && envelope.gates.suppliedResults &&
    envelope.gates.inferenceThroughput && envelope.gates.swarmLifecycle && envelope.gates.cascade && envelope.gates.commitBinding && envelope.gates.signature ? 'PASS' : 'HOLD';
  envelope.readiness = Object.values(envelope.gates).every(Boolean) ? 'PASS' : 'HOLD';
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'head-proof-envelope.json'),JSON.stringify(envelope,null,2)+'\n',{mode:0o600});
  process.stdout.write(JSON.stringify({readiness:envelope.readiness,verificationStatus:envelope.verificationStatus,commitSha:envelope.commitSha,gates:envelope.gates,artifact:path.join(out,'head-proof-envelope.json')})+'\n');
  if (envelope.verificationStatus !== 'PASS') process.exitCode=2;
}
if (require.main === module) { try { main(); } catch(error) { process.stderr.write(String(error && error.message || error)+'\n'); process.exitCode=1; } }
module.exports = {evaluate,signEnvelope,verifySignedDocument,verifyLaunchArtifacts,canonical};
