'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function stable(v){if(Array.isArray(v))return '['+v.map(stable).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';return JSON.stringify(v);}
function digest(v){return crypto.createHash('sha256').update(v).digest('hex');}
class EventLedger{
 constructor(file){this.filePath=path.resolve(file);fs.mkdirSync(path.dirname(this.filePath),{recursive:true});this.queue=Promise.resolve();}
 append(event){
  const run=async()=>{let prev='0'.repeat(64);if(fs.existsSync(this.filePath)){const lines=fs.readFileSync(this.filePath,'utf8').split(/\r?\n/).filter(Boolean);if(lines.length)prev=JSON.parse(lines[lines.length-1]).integrity.event_hash;}
   const unsigned={schema:'heavenzfire.event.v1',...event},hash=digest(prev+stable(unsigned)),record={...unsigned,integrity:{prev_hash:prev,event_hash:hash}};
   const fd=fs.openSync(this.filePath,'a',0o600);try{fs.writeSync(fd,JSON.stringify(record)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}return record;};
  const pending=this.queue.then(run);this.queue=pending.catch(()=>{});return pending;
 }
 static verify(file){
  if(!fs.existsSync(file))return {ok:true,events:0,head:'0'.repeat(64)};
  const lines=fs.readFileSync(file,'utf8').split(/\r?\n/).filter(Boolean);let prev='0'.repeat(64);
  for(let i=0;i<lines.length;i++){let rec;try{rec=JSON.parse(lines[i]);}catch{return {ok:false,events:i,error:'invalid_json_line_'+(i+1)};}
   const {integrity,...unsigned}=rec;if(!integrity||integrity.prev_hash!==prev)return {ok:false,events:i,error:'previous_hash_mismatch_line_'+(i+1)};
   const expected=digest(prev+stable(unsigned));if(integrity.event_hash!==expected)return {ok:false,events:i,error:'event_hash_mismatch_line_'+(i+1)};prev=expected;
  }
  return {ok:true,events:lines.length,head:prev};
 }
}
module.exports={EventLedger};
