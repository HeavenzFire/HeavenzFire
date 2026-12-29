'use strict';
const provenance = require('./build-provenance.js');
const COMMIT = /^[a-f0-9]{40}$/;
function invalid(reason) { return {ok:false,decision:'invalid',reason,exitCode:2}; }
function hold(reason) { return {ok:false,decision:'hold',reason,exitCode:1}; }
function evaluate({record,artifactBytes,publicKey,policy,now=Date.now()}={}) {
  try {
    if (!policy || typeof policy !== 'object' || !Array.isArray(policy.trustedBuilderKeyIds) ||
        policy.trustedBuilderKeyIds.length === 0 || policy.trustedBuilderKeyIds.some(x=>typeof x!=='string'||!/^[a-f0-9]{64}$/.test(x)) ||
        new Set(policy.trustedBuilderKeyIds).size !== policy.trustedBuilderKeyIds.length ||
        typeof policy.repository !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(policy.repository) ||
        !Array.isArray(policy.allowedRefs) || !policy.allowedRefs.length || policy.allowedRefs.some(x=>typeof x!=='string'||!x) ||
        !Array.isArray(policy.allowedWorkflows) || !policy.allowedWorkflows.length || policy.allowedWorkflows.some(x=>typeof x!=='string'||!x) ||
        !Number.isSafeInteger(policy.maxAgeSeconds) || policy.maxAgeSeconds < 1 ||
        !Number.isSafeInteger(policy.futureSkewSeconds) || policy.futureSkewSeconds < 0 ||
        !Number.isFinite(now)) return invalid('trust_policy_schema_invalid');
    if (!record || typeof record!=='object' || !COMMIT.test(record.commitSha||'')) return invalid('provenance_record_invalid');
    const context = {repository:record.repository,ref:record.ref,commitSha:record.commitSha,workflow:record.workflow,runId:record.runId,runAttempt:record.runAttempt};
    const verified = provenance.verify(record,{context,artifactBytes,publicKey});
    if (verified.exitCode===2) return invalid(verified.reason);
    if (verified.exitCode!==0) return hold(verified.reason);
    if (record.repository!==policy.repository) return hold('repository_not_trusted');
    if (!policy.allowedRefs.includes(record.ref)) return hold('ref_not_allowed');
    if (!policy.allowedWorkflows.includes(record.workflow)) return hold('workflow_not_allowed');
    if (!policy.trustedBuilderKeyIds.includes(record.builderKeyId)) return hold('builder_key_not_trusted');
    const age=(now-Date.parse(record.timestamp))/1000;
    if (age < -policy.futureSkewSeconds) return hold('provenance_from_future');
    if (age > policy.maxAgeSeconds) return hold('provenance_expired');
    return {ok:true,decision:'accept',reason:'trusted_build_provenance',exitCode:0,
      commitSha:record.commitSha,artifactSha256:record.artifactSha256,builderKeyId:record.builderKeyId};
  } catch(e) { return invalid(e.code||'trust_policy_verification_failed'); }
}
module.exports={evaluate};
