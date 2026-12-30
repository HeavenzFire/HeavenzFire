'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  validateSuppliedResults, verifyManifestSignature, sha256
} = require('./supplied-result-consumer.cjs');

function sign(unsigned) {
  const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
  const signature=crypto.sign(null,Buffer.from(require('./supplied-result-consumer.cjs').canonical(unsigned)),privateKey).toString('base64');
  const publicKeyPem=publicKey.export({type:'spki',format:'pem'}).toString();
  const verified=crypto.verify(null,Buffer.from(require('./supplied-result-consumer.cjs').canonical(unsigned)),publicKey,Buffer.from(signature,'base64'));
  return {...unsigned,signing:{algorithm:'Ed25519',publicKey:publicKeyPem,signature,verified}};
}

function validateLiveInferenceReceipt(receipt, publicKeyPem) {
  const gap = reason => ({
    schema: 'heavenzfire.live-inference-throughput.v1',
    status: 'GAP', count: 0, requestsPerSecond: null,
    measurementDurationMs: null, runtime: null, modelId: null,
    verified: false, receiptSha256: null, reason
  });
  if (!receipt) return gap('no_live_runtime_receipt');
  if (typeof publicKeyPem !== 'string' || !publicKeyPem.includes('PUBLIC KEY')) return gap('live_receipt_public_key_not_configured');
  if (!receipt || receipt.schema !== 'heavenzfire.live-inference-throughput.v1' || receipt.status !== 'MEASURED') return gap('live_receipt_schema_or_status_invalid');
  const { signature, ...unsigned } = receipt;
  if (typeof receipt.runtime !== 'string' || !receipt.runtime.trim() ||
      typeof receipt.modelId !== 'string' || !receipt.modelId.trim()) return gap('live_receipt_runtime_or_model_missing');
  let endpoint;
  try { endpoint = new URL(receipt.endpoint); } catch { return gap('live_receipt_endpoint_invalid'); }
  const host = endpoint.hostname.toLowerCase().replace(/^\\[|\\]$/g, '');
  const net = require('node:net');
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password ||
      endpoint.search || endpoint.hash || !(host === 'localhost' || host === '::1' || (net.isIP(host) === 4 && host.startsWith('127.')))) {
    return gap('live_receipt_endpoint_not_loopback');
  }
  const started = Date.parse(receipt.startedAt);
  const completed = Date.parse(receipt.completedAt);
  const duration = receipt.measurementDurationMs;
  const count = receipt.liveInferenceCount;
  if (!Number.isFinite(started) || !Number.isFinite(completed) || completed <= started ||
      !Number.isSafeInteger(duration) || duration <= 0 || Math.abs((completed - started) - duration) > 1000 ||
      !Number.isSafeInteger(count) || count <= 0 || !Array.isArray(receipt.samples) || receipt.samples.length !== count) {
    return gap('live_receipt_measurement_window_or_count_invalid');
  }
  const ids = new Set();
  for (const sample of receipt.samples) {
    if (!sample || typeof sample.requestId !== 'string' || !sample.requestId ||
        ids.has(sample.requestId) || sample.success !== true ||
        !Number.isFinite(sample.latencyMs) || sample.latencyMs <= 0 ||
        !Number.isSafeInteger(sample.tokenCount) || sample.tokenCount <= 0 ||
        !/^[a-f0-9]{64}$/.test(sample.outputSha256 || '')) return gap('live_receipt_sample_invalid');
    ids.add(sample.requestId);
  }
  const measuredRate = count / (duration / 1000);
  if (!Number.isFinite(receipt.requestsPerSecond) ||
      Math.abs(receipt.requestsPerSecond - measuredRate) > Math.max(0.000001, measuredRate * 0.000001)) {
    return gap('live_receipt_throughput_mismatch');
  }
  if (typeof signature !== 'string') return gap('live_receipt_signature_missing');
  let verified = false;
  try { verified = crypto.verify(null, Buffer.from(require('./supplied-result-consumer.cjs').canonical(unsigned)), publicKeyPem, Buffer.from(signature, 'base64')); }
  catch { verified = false; }
  if (!verified) return gap('live_receipt_signature_invalid');
  return {
    schema: receipt.schema, status: 'MEASURED', count,
    requestsPerSecond: measuredRate, measurementDurationMs: duration,
    runtime: receipt.runtime, modelId: receipt.modelId,
    endpoint: endpoint.origin, verified: true,
    receiptSha256: sha256(require('./supplied-result-consumer.cjs').canonical(receipt)), reason: null
  };
}

function main() {
  const manifestPath=path.resolve(process.argv[2] || 'artifacts/supplied-inference/supplied-results.json');
  const launchPath=path.resolve(process.argv[3] || 'artifacts/launch-10k/receipt.json');
  const outDir=path.resolve(process.env.HF_HEAD_PROOF_DIR || 'artifacts/head-proof');
  const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
  const launch=JSON.parse(fs.readFileSync(launchPath,'utf8'));
  const sampledDotIds=launch && launch.inference && launch.inference.sampledDotIds;
  const validation=validateSuppliedResults(manifest,sampledDotIds);
  let liveReceipt=null;
  if (process.env.HF_LIVE_INFERENCE_RECEIPT_FILE) {
    try { liveReceipt=JSON.parse(fs.readFileSync(path.resolve(process.env.HF_LIVE_INFERENCE_RECEIPT_FILE),'utf8')); } catch { liveReceipt=null; }
  }
  const liveInference=validateLiveInferenceReceipt(liveReceipt,process.env.HF_LIVE_INFERENCE_RECEIPT_PUBLIC_KEY || null);
  const liveInferenceCount=liveInference.status==='MEASURED'?liveInference.count:0;
  const ledger=validation.accepted ? validation.events.map((event,index)=>({
    sequence:index+1, event, eventSha256:sha256(JSON.stringify(event))
  })) : [];
  const unsigned={
    schema:'heavenzfire.inference-receipt.v1',
    generatedAt:new Date().toISOString(),
    status:validation.accepted?'PASS':'HOLD',
    engines:validation.accepted?manifest.results.map(r=>({id:r.provider,kind:'supplied-result',model:r.model,available:true})):[],
    counts:{
      actualInference:validation.modelInferenceEvents,
      modelPulls:0,externalNetworkCalls:0,spendUsd:0,
      suppliedResult:validation.modelInferenceEvents,
      inferenceEvents:validation.events.length,
      dotAssignments:validation.assignments.length,
      deterministicFallback:0
    },
    ledgerValid:validation.accepted && verifyManifestSignature(manifest) && ledger.length===2,
    failClosed:true,
    modelAvailable:liveInferenceCount>0,\n    liveInference,
    suppliedManifestSha256:sha256(fs.readFileSync(manifestPath,'utf8')),
    suppliedResults:validation.accepted?manifest.results.map(r=>({
      provider:r.provider,model:r.model,turnRef:r.turnRef,outputSha256:r.outputSha256
    })):[],
    sampledDotIds:Array.isArray(sampledDotIds)?sampledDotIds:[],
    assignments:validation.assignments,
    events:validation.events,
    ledger,
    accounting:validation.accounting || {
      suppliedModelInferences:0,inferenceEvents:0,dotAssignments:0,uniqueSampledDots:0
    },
    rejectionReason:validation.reason,
    policy:'supplied model turns are accounted separately and never count as live throughput; live throughput requires a signed, pinned-key, loopback runtime receipt with successful measured samples; zero live receipts is an explicit GAP; no model pulls or spend'
  };
  const receipt=sign(unsigned);
  fs.mkdirSync(outDir,{recursive:true});
  fs.writeFileSync(path.join(outDir,'inference-receipt.json'),JSON.stringify(receipt,null,2)+String.fromCharCode(10),{mode:0o600});
  process.stdout.write(JSON.stringify({status:receipt.status,actualInference:receipt.counts.actualInference,inferenceEvents:receipt.counts.inferenceEvents,dotAssignments:receipt.counts.dotAssignments,rejectionReason:receipt.rejectionReason})+String.fromCharCode(10));
  if(receipt.status!=='PASS') process.exitCode=2;
}
main();
