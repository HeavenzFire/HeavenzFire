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
function main() {
  const manifestPath=path.resolve(process.argv[2] || 'artifacts/supplied-inference/supplied-results.json');
  const launchPath=path.resolve(process.argv[3] || 'artifacts/launch-10k/receipt.json');
  const outDir=path.resolve(process.env.HF_HEAD_PROOF_DIR || 'artifacts/head-proof');
  const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
  const launch=JSON.parse(fs.readFileSync(launchPath,'utf8'));
  const sampledDotIds=launch && launch.inference && launch.inference.sampledDotIds;
  const validation=validateSuppliedResults(manifest,sampledDotIds);
  const ledger=validation.accepted ? validation.events.map((event,index)=>({
    sequence:index+1, event, eventSha256:sha256(JSON.stringify(event))
  })) : [];
  const unsigned={
    schema:'heavenzfire.inference-receipt.v1',
    generatedAt:new Date().toISOString(),
    status:validation.accepted?'HOLD':'HOLD',
    verificationStatus:validation.accepted?'PASS':'HOLD',
    inferenceThroughput:{live:{events:0,eventsPerSecond:null,status:'GAP',evidence:null},
      supplied:{events:validation.modelInferenceEvents,assignments:validation.assignments.length,status:'SUPPLIED_ONLY'},
      policy:'Supplied provider results are not live inference and never contribute to live throughput.'},

    engines:validation.accepted?manifest.results.map(r=>({id:r.provider,kind:'supplied-result',model:r.model,available:true})):[],
    counts:{
      actualInference:0,liveInference:0,
      modelPulls:0,externalNetworkCalls:0,spendUsd:0,
      suppliedResult:validation.modelInferenceEvents,
      inferenceEvents:validation.events.length,
      dotAssignments:validation.assignments.length,
      deterministicFallback:0
    },
    ledgerValid:validation.accepted && verifyManifestSignature(manifest) && ledger.length===2,
    failClosed:true,
    modelAvailable:false,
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
    policy:'accept exactly two signed supplied model-turn outputs; assign each to the same 100 sampled Dots; emit one inference event per supplied result; no live model calls, pulls, network, or spend'
  };
  const receipt=sign(unsigned);
  fs.mkdirSync(outDir,{recursive:true});
  fs.writeFileSync(path.join(outDir,'inference-receipt.json'),JSON.stringify(receipt,null,2)+String.fromCharCode(10),{mode:0o600});
  process.stdout.write(JSON.stringify({status:receipt.status,verificationStatus:receipt.verificationStatus,
    inferenceThroughput:receipt.inferenceThroughput,actualInference:receipt.counts.actualInference,
    suppliedResult:receipt.counts.suppliedResult,inferenceEvents:receipt.counts.inferenceEvents,
    dotAssignments:receipt.counts.dotAssignments,rejectionReason:receipt.rejectionReason})+String.fromCharCode(10));
  if(receipt.verificationStatus!=='PASS') process.exitCode=2;
}
main();
