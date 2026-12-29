'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');

const SCHEMA = 'heavenzfire.run-receipt-collector.v1';
const P0 = /(launch|cascade|sweep)/i;
const MATCH_ARTIFACT = /(receipt|launch)/i;

function canonical(value) {
  if (value === null || typeof value !== 'object') {
    const s = JSON.stringify(value);
    if (s === undefined) throw new TypeError('non_json_value');
    return s;
  }
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}
function digest(value) {
  return crypto.createHash('sha256').update(canonical(value), 'utf8').digest('hex');
}
function verifySignature(payload, signature, publicKey) {
  if (!signature) return { present: false, verified: false };
  if (signature.algorithm !== 'Ed25519' || typeof signature.value !== 'string') return { present: true, verified: false, error: 'signature_shape_invalid' };
  if (!publicKey) return { present: true, verified: false, error: 'signature_public_key_required' };
  try {
    const key = publicKey.type === 'public' ? publicKey : crypto.createPublicKey(publicKey);
    const bytes = Buffer.from(signature.value, 'base64');
    const verified = bytes.length === 64 && crypto.verify(null, Buffer.from(canonical(payload)), key, bytes);
    return { present: true, verified, ...(verified ? {} : { error: 'signature_invalid' }) };
  } catch { return { present: true, verified: false, error: 'signature_invalid' }; }
}
function verifyEmbeddedReceipt(receipt, publicKey) {
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) return { valid: false, errors: ['receipt_missing_or_invalid'] };
  const { integrity, ...payload } = receipt;
  const errors = [];
  if (!integrity || !/^[a-f0-9]{64}$/.test(integrity.sha256 || '')) errors.push('receipt_sha256_missing_or_malformed');
  else if (digest(payload) !== integrity.sha256) errors.push('receipt_sha256_mismatch');
  const sig = verifySignature({ ...payload, integrity: { sha256: integrity && integrity.sha256 } }, integrity && integrity.signature, publicKey);
  if (sig.error) errors.push(sig.error);
  return { valid: errors.length === 0, sha256: integrity && integrity.sha256 || null, signaturePresent: sig.present, signatureVerified: sig.verified, errors };
}
function isP0(run) {
  return P0.test([run.name, run.display_title, run.path, run.workflow_name].filter(Boolean).join(' '));
}
function normalizeArtifact(a, publicKey) {
  const item = {
    id: Number(a.id),
    name: String(a.name || ''),
    sizeInBytes: Number(a.size_in_bytes || 0),
    expired: Boolean(a.expired),
    createdAt: a.created_at || null,
    updatedAt: a.updated_at || null,
    archiveUrl: typeof a.archive_download_url === 'string' ? a.archive_download_url : null,
    digest: typeof a.digest === 'string' ? a.digest.replace(/^sha256:/, '').toLowerCase() : null
  };
  const errors = [];
  if (!Number.isSafeInteger(item.id) || item.id <= 0) errors.push('artifact_id_invalid');
  if (!MATCH_ARTIFACT.test(item.name)) errors.push('artifact_name_not_receipt_or_launch');
  if (!item.digest) errors.push('artifact_digest_missing');
  else if (!/^[a-f0-9]{64}$/.test(item.digest)) errors.push('artifact_digest_malformed');
  let embedded = null;
  if (a.receipt !== undefined) {
    embedded = verifyEmbeddedReceipt(a.receipt, publicKey);
    if (!embedded.valid) errors.push(...embedded.errors);
  }
  const signature = verifySignature({ id: item.id, name: item.name, digest: item.digest }, a.signature, publicKey);
  if (signature.error) errors.push(signature.error);
  return { ...item, embeddedReceipt: embedded, signaturePresent: signature.present, signatureVerified: signature.verified, valid: errors.length === 0, errors };
}
function normalizeRun(run, artifacts, publicKey) {
  const selected = (artifacts || []).filter(a => MATCH_ARTIFACT.test(String(a.name || ''))).map(a => normalizeArtifact(a, publicKey)).sort((a,b) => a.name.localeCompare(b.name) || a.id-b.id);
  const errors = selected.flatMap(a => a.errors.map(e => 'artifact_' + a.id + ':' + e));
  if (!selected.length) errors.push('matching_receipt_or_launch_artifact_missing');
  const id = Number(run.id);
  return {
    id,
    name: String(run.name || run.display_title || 'unnamed'),
    workflowPath: String(run.path || ''),
    branch: String(run.head_branch || ''),
    conclusion: String(run.conclusion || ''),
    createdAt: new Date(run.created_at).toISOString(),
    updatedAt: new Date(run.updated_at || run.created_at).toISOString(),
    htmlUrl: typeof run.html_url === 'string' ? run.html_url : null,
    artifacts: selected,
    valid: errors.length === 0,
    errors
  };
}
function sortRuns(a,b) {
  return a.createdAt.localeCompare(b.createdAt) || a.updatedAt.localeCompare(b.updatedAt) || a.id-b.id;
}
function createReport(workflowRuns, options = {}) {
  const completedP0 = workflowRuns.filter(r => r.status === 'completed' && isP0(r)).map(r => normalizeRun(r, r.artifacts || [], options.publicKey)).sort(sortRuns);
  const payload = {
    schema: SCHEMA,
    generatedAt: new Date(Number.isFinite(options.now) ? options.now : Date.now()).toISOString(),
    source: { provider: 'github-actions-rest', repository: options.repository || 'unknown', branch: options.branch || null },
    summary: {
      completedP0Runs: completedP0.length,
      validRuns: completedP0.filter(r => r.valid).length,
      invalidRuns: completedP0.filter(r => !r.valid).length,
      matchingArtifacts: completedP0.reduce((n,r) => n+r.artifacts.length, 0)
    },
    runs: completedP0
  };
  return { ...payload, integrity: { sha256: digest(payload) } };
}
function validateReport(report) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) return { valid:false, errors:['report_shape_invalid'] };
  const { integrity, ...payload } = report;
  const errors = [];
  if (report.schema !== SCHEMA) errors.push('schema_invalid');
  if (!integrity || !/^[a-f0-9]{64}$/.test(integrity.sha256 || '')) errors.push('sha256_missing_or_malformed');
  else if (digest(payload) !== integrity.sha256) errors.push('sha256_mismatch');
  if (!Array.isArray(report.runs)) errors.push('runs_invalid');
  else {
    const sorted=[...report.runs].sort(sortRuns);
    if (canonical(sorted)!==canonical(report.runs)) errors.push('run_order_invalid');
    if (report.runs.some(r=>!Number.isSafeInteger(r.id)||!['completed'].includes(r.status||'completed')||!Array.isArray(r.artifacts))) errors.push('run_record_invalid');
  }
  if (!report.summary || canonical(report.summary)!==canonical({
    completedP0Runs: report.runs ? report.runs.length : 0,
    validRuns: report.runs ? report.runs.filter(r=>r.valid).length : 0,
    invalidRuns: report.runs ? report.runs.filter(r=>!r.valid).length : 0,
    matchingArtifacts: report.runs ? report.runs.reduce((n,r)=>n+r.artifacts.length,0) : 0
  })) errors.push('summary_mismatch');
  return { valid:errors.length===0, errors };
}
async function getJson(url) {
  const response=await fetch(url,{headers:{accept:'application/vnd.github+json','x-github-api-version':'2022-11-28'}});
  if(!response.ok) throw new Error('github_http_'+response.status);
  return response.json();
}
async function fetchAll(url) {
  const out=[];
  for(let page=0;page<10&&url;page++){
    const response=await fetch(url,{headers:{accept:'application/vnd.github+json','x-github-api-version':'2022-11-28'}});
    if(!response.ok) throw new Error('github_http_'+response.status);
    const data=await response.json();
    if(!Array.isArray(data.workflow_runs)) throw new Error('github_runs_shape_invalid');
    out.push(...data.workflow_runs);
    const link=response.headers.get('link')||'';
    const next=link.split(',').map(x=>x.trim()).find(x=>/rel="next"/.test(x));
    url=next?new URL(next.slice(next.indexOf('<')+1,next.indexOf('>'))):null;
  }
  return out;
}
async function collect(repository, branch, options={}) {
  const parts=repository.split('/');
  if(parts.length!==2||!parts[0]||!parts[1]) throw new Error('repository_invalid');
  const [owner,name]=parts;
  const url=new URL(`https://api.github.com/repos/${owner}/${name}/actions/runs`);
  url.searchParams.set('branch',branch); url.searchParams.set('status','completed'); url.searchParams.set('per_page','100');
  const runs=await fetchAll(url);
  const selected=runs.filter(r=>r.status==='completed'&&isP0(r));
  for(const run of selected){
    const endpoint=`https://api.github.com/repos/${owner}/${name}/actions/runs/${run.id}/artifacts?per_page=100`;
    const data=await getJson(endpoint);
    if(!Array.isArray(data.artifacts)) throw new Error('github_artifacts_shape_invalid:' + run.id);
    run.artifacts=data.artifacts;
  }
  return createReport(selected,{...options,repository,branch});
}
function parseArgs(argv) {
  const out={};
  for(let i=0;i<argv.length;i++){
    if(!argv[i].startsWith('--')||!argv[i+1]||argv[i+1].startsWith('--')) throw new Error('usage_invalid');
    out[argv[i].slice(2)]=argv[++i];
  }
  return out;
}
async function main(argv) {
  try{
    const args=parseArgs(argv);
    if(args.help){process.stdout.write('node run-receipts.cjs --repo owner/name --branch branch [--input runs.json] [--output report.json] [--public-key key.pem] [--now ISO]\\nnode run-receipts.cjs --verify report.json\\n');return 0;}
    if(args.verify){
      const report=JSON.parse(fs.readFileSync(args.verify,'utf8'));
      const result=validateReport(report);process.stdout.write(JSON.stringify(result)+'\\n');return result.valid?0:2;
    }
    if(!args.repo||!args.branch) throw new Error('usage_repo_and_branch_required');
    const now=args.now?Date.parse(args.now):Date.now();
    if(!Number.isFinite(now)) throw new Error('now_invalid');
    let report;
    if(args.input){
      const raw=JSON.parse(fs.readFileSync(args.input,'utf8'));
      const runs=Array.isArray(raw)?raw:raw.workflow_runs;
      if(!Array.isArray(runs)) throw new Error('input_runs_invalid');
      report=createReport(runs,{repository:args.repo,branch:args.branch,now,publicKey:args['public-key']?fs.readFileSync(args['public-key'],'utf8'):undefined});
    }else report=await collect(args.repo,args.branch,{now,publicKey:args['public-key']?fs.readFileSync(args['public-key'],'utf8'):undefined});
    const result=JSON.stringify(report,null,2)+'\\n';
    if(args.output) fs.writeFileSync(args.output,result,{mode:0o600});
    process.stdout.write(result);
    return report.summary.invalidRuns?1:0;
  }catch(e){process.stderr.write(String(e.message||e)+'\\n');return 2;}
}
if(require.main===module) main(process.argv.slice(2)).then(code=>{process.exitCode=code;});
module.exports={SCHEMA,canonical,digest,verifySignature,verifyEmbeddedReceipt,isP0,normalizeArtifact,normalizeRun,sortRuns,createReport,validateReport,collect,parseArgs,main};
