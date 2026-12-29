'use strict';
const fs=require('node:fs'),path=require('node:path');
const control=require('../../src/core/emergency-root-control.js');
function read(p){return JSON.parse(fs.readFileSync(path.resolve(p),'utf8'));}
function write(p,v){fs.writeFileSync(path.resolve(p),JSON.stringify(v,null,2)+'\n',{flag:'wx'});}
function main(argv){
 const [cmd,...a]=argv;
 try{
  if(cmd==='build'){
   const [stateFile,action,commitSha,privateKeyFile,outputFile,...rest]=a;
   const targetKeyId=action==='revoke'?rest[0]:null;
   const reason=action==='revoke'?rest[1]:rest[0];
   const timestamp=action==='revoke'?rest[2]:rest[1];
   if(!outputFile||!reason||(action==='revoke'&&!targetKeyId))return 2;
   const record=control.build({trustedState:read(stateFile),action,commitSha,targetKeyId,reason,...(timestamp?{timestamp}:{})},fs.readFileSync(path.resolve(privateKeyFile),'utf8'));
   write(outputFile,record);process.stdout.write(JSON.stringify({action:record.action,eventId:record.eventId,sequence:record.sequence})+'\n');return action==='freeze'?1:0;
  }
  if(cmd==='verify'){
   const [recordFile,stateFile,publicKeyFile]=a;if(!publicKeyFile)return 2;
   const out=control.verify(read(recordFile),read(stateFile),fs.readFileSync(path.resolve(publicKeyFile),'utf8'));process.stdout.write(JSON.stringify(out)+'\n');return out.exitCode;
  }
  process.stderr.write('usage: node tools/release/emergency-root-control.cjs build <state.json> <freeze|revoke> <commit-sha> <private.pem> <output.json> <reason> [iso-timestamp] (revoke additionally requires <target-key-id>) | verify <record.json> <state.json> <public.pem>\n');return 2;
 }catch(e){process.stderr.write('emergency-root-control-invalid: '+e.message+'\n');return 2;}
}
if(require.main===module)process.exitCode=main(process.argv.slice(2));
module.exports={main};
