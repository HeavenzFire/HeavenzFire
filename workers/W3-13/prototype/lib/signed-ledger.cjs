'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function stable(v){if(Array.isArray(v))return '['+v.map(stable).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';return JSON.stringify(v);}
function hash(v){return crypto.createHash('sha256').update(v).digest('hex');}
class SignedLedger {
  constructor(file,{privateKeyPath,publicKeyPath}={}) {
    this.filePath=path.resolve(file);this.privateKeyPath=path.resolve(privateKeyPath||this.filePath+'.ed25519-private.pem');this.publicKeyPath=path.resolve(publicKeyPath||this.filePath+'.ed25519-public.pem');this.queue=Promise.resolve();
    fs.mkdirSync(path.dirname(this.filePath),{recursive:true});this.keys=this.loadOrCreateKeys();
  }
  loadOrCreateKeys(){
    if(fs.existsSync(this.privateKeyPath)&&fs.existsSync(this.publicKeyPath))return {privateKey:crypto.createPrivateKey(fs.readFileSync(this.privateKeyPath)),publicKey:crypto.createPublicKey(fs.readFileSync(this.publicKeyPath))};
    if(fs.existsSync(this.privateKeyPath)||fs.existsSync(this.publicKeyPath))throw new Error('ledger_keypair_incomplete_refusing_regeneration');
    const pair=crypto.generateKeyPairSync('ed25519'),priv=pair.privateKey.export({type:'pkcs8',format:'pem'}),pub=pair.publicKey.export({type:'spki',format:'pem'});
    fs.writeFileSync(this.privateKeyPath,priv,{mode:0o600,flag:'wx'});fs.chmodSync(this.privateKeyPath,0o600);fs.writeFileSync(this.publicKeyPath,pub,{mode:0o644,flag:'wx'});
    return pair;
  }
  append(event){
    const run=async()=>{let prev='0'.repeat(64);if(fs.existsSync(this.filePath)){const existing=SignedLedger.verify(this.filePath);if(!existing.ok)throw new Error('existing_ledger_invalid_refusing_append');const currentKey=hash(this.keys.publicKey.export({type:'spki',format:'pem'}).toString());if(existing.events&&existing.key_id!==currentKey)throw new Error('ledger_signing_key_mismatch_refusing_append');prev=existing.head;}
      const unsigned={schema:'heavenzfire.event.v1',...event};const payload=prev+stable(unsigned),eventHash=hash(payload),signature=crypto.sign(null,Buffer.from(payload),this.keys.privateKey).toString('base64');
      const publicKey=this.keys.publicKey.export({type:'spki',format:'pem'}).toString(),keyId=hash(publicKey);
      const record={...unsigned,integrity:{prev_hash:prev,event_hash:eventHash,algorithm:'Ed25519',key_id:keyId,public_key:publicKey,signature}};
      const fd=fs.openSync(this.filePath,'a',0o600);try{fs.writeSync(fd,JSON.stringify(record)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}return record;};
    const pending=this.queue.then(run);this.queue=pending.catch(()=>{});return pending;
  }
  static verify(file,{trustedKeyId}={}){
    if(!fs.existsSync(file))return {ok:true,events:0,head:'0'.repeat(64)};
    const lines=fs.readFileSync(file,'utf8').split(/\r?\n/).filter(Boolean);let prev='0'.repeat(64),keyId=null;
    for(let i=0;i<lines.length;i++){let rec;try{rec=JSON.parse(lines[i]);}catch{return {ok:false,events:i,error:'invalid_json_line_'+(i+1)};}
      const {integrity,...unsigned}=rec;if(!integrity||integrity.prev_hash!==prev)return {ok:false,events:i,error:'previous_hash_mismatch_line_'+(i+1)};
      if(integrity.algorithm!=='Ed25519'||typeof integrity.public_key!=='string'||typeof integrity.signature!=='string')return {ok:false,events:i,error:'signature_missing_line_'+(i+1)};
      const currentKey=hash(integrity.public_key);if(currentKey!==integrity.key_id||(keyId&&keyId!==currentKey)||(trustedKeyId&&trustedKeyId!==currentKey))return {ok:false,events:i,error:'signing_key_mismatch_line_'+(i+1)};keyId=currentKey;
      const payload=prev+stable(unsigned),expected=hash(payload);if(integrity.event_hash!==expected||!crypto.verify(null,Buffer.from(payload),crypto.createPublicKey(integrity.public_key),Buffer.from(integrity.signature,'base64')))return {ok:false,events:i,error:'signature_or_hash_invalid_line_'+(i+1)};
      prev=expected;
    }
    return {ok:true,events:lines.length,head:prev,key_id:keyId,algorithm:'Ed25519'};
  }
}
module.exports={SignedLedger};
