'use strict';
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const VERSION=1;
const TYPES=new Set(['string','number','boolean','object','array','null','unknown']);
const LABELS=new Set(['OBSERVED','MEASURED','USER_REPORTED','INFERRED','UNKNOWN']);
const CLAIMED=new Set(['asserted','not-asserted','unknown']);
const MEASURED=new Set(['verified','not-verified','contradicted','unknown']);
function classify(v){if(v===null)return'null';if(Array.isArray(v))return'array';if(typeof v==='object')return'object';return['string','number','boolean'].includes(typeof v)?typeof v:'unknown';}
function auditOwnSession(entries){
 if(!Array.isArray(entries))throw new TypeError('session_entries_must_be_array');
 const counts=new Map();
 for(const e of entries){if(!e||typeof e!=='object'||Array.isArray(e))throw new TypeError('session_entry_must_be_object');
  const name=String(e.name||'').trim();if(!name||name.length>128||/[\r\n]/.test(name))throw new TypeError('session_entry_name_invalid');
  const type=e.type?String(e.type):classify(e.value);if(!TYPES.has(type))throw new TypeError('session_entry_type_invalid');
  const key=name+'\u0000'+type, row=counts.get(key)||{name,type,count:0};row.count++;counts.set(key,row);
 }
 return{schemaVersion:VERSION,scope:'user-owned-current-session-metadata-only',valuesRedacted:true,entries:[...counts.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.type.localeCompare(b.type))};
}
function normalizeClaims(claims){
 if(!Array.isArray(claims))throw new TypeError('claims_must_be_array');
 return claims.map(c=>{if(!c||typeof c!=='object'||Array.isArray(c))throw new TypeError('claim_must_be_object');
  const id=String(c.id||'').trim();if(!id||id.length>64||/[\r\n]/.test(id))throw new TypeError('claim_id_invalid');
  if(!LABELS.has(c.label))throw new TypeError('claim_evidence_label_required');
  const claimedState=c.claimedState||'unknown',measuredState=c.measuredState||'unknown';
  if(!CLAIMED.has(claimedState)||!MEASURED.has(measuredState))throw new TypeError('claim_state_invalid');
  return{id,label:c.label,claimedState,measuredState};
 });
}
function evaluateSession(input){
 if(!input||typeof input!=='object'||Array.isArray(input))throw new TypeError('session_input_must_be_object');
 const p=input.preferences||{},b=input.budget||{},l=input.loopBreaker||{},local=input.localInference||{},reasons=[];
 let decision='ALLOW';
 if(p.consentGranted!==true){decision='PAUSE';reasons.push('user_consent_not_granted');}
 if(p.optOutRequested===true){decision='PAUSE';reasons.push('user_opt_out_requested');}
 if(p.gpcSignal===true&&p.siteSupportsGpc===true&&p.siteOptOutHonored!==true){decision='PAUSE';reasons.push('gpc_opt_out_not_confirmed_honored');}
 if(p.gpcSignal===true&&p.siteSupportsGpc!==true)reasons.push('gpc_support_unverified_use_user_side_controls');
 for(const [label,used,max] of [['minutes',b.minutesUsed,b.maxMinutes],['requests',b.requestsUsed,b.maxRequests],['pages',b.pagesUsed,b.maxPages]]){
  if(max!==undefined&&(!Number.isFinite(max)||max<0||!Number.isFinite(used)||used<0))throw new TypeError('session_budget_invalid:'+label);
  if(max!==undefined&&used>=max){decision='PAUSE';reasons.push('session_budget_reached:'+label);}
 }
 if(l.frictionEnabled===true&&Number.isInteger(l.consecutivePrompts)&&Number.isInteger(l.threshold)&&l.threshold>0&&l.consecutivePrompts>=l.threshold){decision='PAUSE';reasons.push('loop_breaker_manual_confirmation_required');}
 if(input.sensitiveWork===true&&(local.provider!=='ollama'||local.available!==true)){decision='ABSTAIN';reasons.push('sensitive_work_requires_available_local_ollama');}
 return{schemaVersion:VERSION,protocol:'Spirit Angelus',mode:'compliant-not-shutdown',decision,reasons,claimEvidence:normalizeClaims(input.claims||[]),
  controls:{platformCompliance:'required-no-evasion',telemetry:'user-owned-metadata-only-values-redacted',consentAndOptOut:'honor-user-choice-and-supported-gpc-signals',loopBreaker:l.frictionEnabled===true?'enabled':'not-configured',sessionBudgets:'enforced-by-local-policy-evaluation',exportPortability:'user-initiated-local-export',localInferenceFloor:input.sensitiveWork===true?'ollama-required':'ollama-preferred'},
  ownSessionAudit:auditOwnSession(input.entries||[])};
}
function hashRecord(r){return crypto.createHash('sha256').update(JSON.stringify(r)).digest('hex');}
function appendLedger(file,report,timestamp=new Date().toISOString()){
 if(typeof file!=='string'||!file.trim())throw new TypeError('ledger_path_required');
 const target=path.resolve(file);fs.mkdirSync(path.dirname(target),{recursive:true,mode:0o700});
 const lock=target+'.lock';let lockFd;try{lockFd=fs.openSync(lock,'wx',0o600);}catch{throw new Error('ledger_locked_or_lock_unavailable');}
 try{
  let previousHash=null;
  if(fs.existsSync(target)){const raw=fs.readFileSync(target,'utf8');if(raw&&!raw.endsWith('\n'))throw new Error('ledger_integrity_check_failed');
   let expected=null;for(const line of raw.split('\n').filter(Boolean)){let prev;try{prev=JSON.parse(line);}catch{throw new Error('ledger_integrity_check_failed');}
    const{hash,...body}=prev;if(prev.previousHash!==expected||typeof hash!=='string'||hashRecord(body)!==hash)throw new Error('ledger_integrity_check_failed');expected=hash;}
   previousHash=expected;
  }
  const body={schemaVersion:VERSION,timestamp,previousHash,report},record={...body,hash:hashRecord(body)},fd=fs.openSync(target,'a',0o600);
  try{fs.writeSync(fd,JSON.stringify(record)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  try{fs.chmodSync(target,0o600);}catch{}return record;
 }finally{fs.closeSync(lockFd);fs.unlinkSync(lock);}
}
function exportReport(file,report){if(typeof file!=='string'||!file.trim())throw new TypeError('export_path_required');const target=path.resolve(file);fs.mkdirSync(path.dirname(target),{recursive:true,mode:0o700});fs.writeFileSync(target,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});return target;}
function main(argv){const a=Object.create(null);for(let i=0;i<argv.length;i+=2){const k=argv[i];if(!['--input','--ledger','--export'].includes(k)||!argv[i+1])throw new Error('usage: node spirit-angelus.cjs --input session.json --ledger ledger.jsonl [--export report.json]');a[k]=argv[i+1];}
 if(!a['--input']||!a['--ledger'])throw new Error('usage: node spirit-angelus.cjs --input session.json --ledger ledger.jsonl [--export report.json]');
 const report=evaluateSession(JSON.parse(fs.readFileSync(a['--input'],'utf8'))),ledger=appendLedger(a['--ledger'],report);if(a['--export'])exportReport(a['--export'],report);
 process.stdout.write(JSON.stringify({decision:report.decision,reasons:report.reasons,auditEntryCount:report.ownSessionAudit.entries.length,ledgerHash:ledger.hash,valuesRedacted:true})+'\n');if(report.decision!=='ALLOW')process.exitCode=2;
}
if(require.main===module){try{main(process.argv.slice(2));}catch(e){process.stderr.write(String(e.message||e)+'\n');process.exitCode=1;}}
module.exports={auditOwnSession,normalizeClaims,evaluateSession,appendLedger,exportReport,hashRecord};
