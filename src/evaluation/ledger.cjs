'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {sha256,stable}=require('./index.cjs');
function parseLedger(text){
 if(!text)return [];
 return text.split('\n').filter(Boolean).map((line,i)=>{try{return JSON.parse(line);}catch{throw new Error('ledger_corrupt_json_line_'+(i+1));}});
}
function verifyEntries(entries){
 let previous='GENESIS';
 for(let i=0;i<entries.length;i++){const e=entries[i];if(!e||e.sequence!==i+1||e.previous_hash!==previous||!e.record||typeof e.record!=='object')throw new Error('ledger_chain_invalid_at_'+(i+1));const expected=sha256({sequence:e.sequence,previous_hash:previous,record:e.record});if(e.entry_hash!==expected)throw new Error('ledger_hash_mismatch_at_'+(i+1));previous=e.entry_hash;}
 return Object.freeze({valid:true,count:entries.length,head_hash:previous});
}
function createEvaluationLedger(filePath){
 if(typeof filePath!=='string'||!filePath.trim())throw new TypeError('ledger_path_required');
 const destination=path.resolve(filePath);let queue=Promise.resolve();
 async function read(){let content;try{content=await fs.readFile(destination,'utf8');}catch(e){if(e.code==='ENOENT')content='';else throw e;}const entries=parseLedger(content);return Object.freeze({entries:Object.freeze(entries),verification:verifyEntries(entries)});}
 function append(record){
  const operation=queue.then(async()=>{if(!record||typeof record!=='object'||Array.isArray(record))throw new TypeError('ledger_record_required');await fs.mkdir(path.dirname(destination),{recursive:true});const current=await read(),previous=current.verification.head_hash;const entry={sequence:current.entries.length+1,previous_hash:previous,record:JSON.parse(stable(record))};entry.entry_hash=sha256({sequence:entry.sequence,previous_hash:previous,record:entry.record});const handle=await fs.open(destination,'a',0o600);try{await handle.writeFile(JSON.stringify(entry)+'\n','utf8');await handle.sync();}finally{await handle.close();}return Object.freeze(entry);});
  queue=operation.catch(()=>undefined);return operation;
 }
 return Object.freeze({read,append});
}
module.exports={createEvaluationLedger,parseLedger,verifyEntries};
