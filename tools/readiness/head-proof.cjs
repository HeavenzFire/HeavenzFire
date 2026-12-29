'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');

function sha256(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function verifySignedDocument(document) {
  if (!document || !document.signing || document.signing.algorithm !== 'Ed25519') return false;
  const {signing,...body} = document;
  try { return crypto.verify(null,Buffer.from(canonical(body)),signing.publicKey,Buffer.from(signing.signature,'base64')); }
  catch { return false; }
}
function canonical(value) {
  if (Array.isArray(value)) return '['+value.map(canonical).join(',')+']';
  if (value && typeof value === 'object') return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}';
  return JSON.stringify(value);
}
function evaluate({headSha,gitHead,launch,inference}) {
  const commitBinding = /^[0-9a-f]{40}$/.test(headSha || '') && headSha === gitHead;
  const launchMetrics = launch && launch.metrics || {};
  const launchSignature = launch && launch.verification || {};
  const launchPass = !!launch && launch.schema === 'heavenzfire.forked-dot-entrypoint-receipt.v1' &&
    launch.invocation && launch.invocation.workers === 256 && launch.invocation.dots === 10000 &&
    launchMetrics.completed === 10000 && launchMetrics.uniqueReceipts === 10000 &&
    launchMetrics.verifiedReceipts === 10000 && launchMetrics.exactlyOnce === true &&
    launchMetrics.distinctPids >= 256 && launchMetrics.peakLiveWorkers >= 256 &&
    launchSignature.summarySignatureVerified === true && launchSignature.workerReceiptsVerified === true;
  const killRestart = launchMetrics.killCount === 128 && launchMetrics.recoveries >= 128 &&
    launchMetrics.errors === 0 && launchMetrics.staleResultMessages === 0;
  const inferencePass = !!inference && inference.schema === 'heavenzfire.inference-receipt.v1' &&
    inference.counts && inference.counts.actualInference === 0 && inference.counts.modelPulls === 0 &&
    inference.counts.externalNetworkCalls === 0 && inference.counts.spendUsd === 0 &&
    inference.ledgerValid === true && inference.failClosed === true && verifySignedDocument(inference);
  const evidenceSignatures = launchSignature.summarySignatureVerified === true &&
    launchSignature.workerReceiptsVerified === true && inferencePass;
  const gates = {launch:launchPass,killRestart,inference:inferencePass,commitBinding,signature:evidenceSignatures};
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
  launch.verification = JSON.parse(fs.readFileSync(path.join(path.dirname(launchPath),'receipt-verification.json'),'utf8'));
  const inference = JSON.parse(fs.readFileSync(inferencePath,'utf8'));
  const evaluated = evaluate({headSha,gitHead,launch,inference});
  const unsigned = {
    schema:'heavenzfire.head-proof-envelope.v1',commitSha:gitHead,generatedAt:new Date().toISOString(),
    readiness:evaluated.readiness,gates:evaluated.gates,
    evidence:{
      launch:{receiptSha256:sha256(fs.readFileSync(launchPath)),metrics:launch.metrics},
      inference:{receiptSha256:sha256(fs.readFileSync(inferencePath)),actualInference:inference.counts.actualInference,modelAvailable:inference.modelAvailable,failClosed:inference.failClosed},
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
module.exports = {evaluate,signEnvelope,verifySignedDocument,canonical};
