'use strict';
const fs=require('node:fs'),path=require('node:path');
const verifier=require('../../src/core/revocation-aware-chain.js');
function read(p){return JSON.parse(fs.readFileSync(path.resolve(p),'utf8'));}
function write(p,v){fs.writeFileSync(path.resolve(p),JSON.stringify(v,null,2)+'\n',{flag:'wx'});}
function main(argv){
 const [cmd,...a]=argv;
 try{
  if(cmd==='build'){const [packet,log,root,keys,privateKey,out,timestamp]=a;if(!out)return 2;const r=verifier.build({packet:read(packet),controlLog:read(log),rootPublicKey:fs.readFileSync(path.resolve(root),'utf8'),publicKeys:read(keys),...(timestamp?{timestamp}:{})},fs.readFileSync(path.resolve(privateKey),'utf8'));write(out,r);process.stdout.write(JSON.stringify({decision:r.decision,verificationId:r.verificationId})+'\n');return r.decision==='release'?0:1;}
  if(cmd==='verify'){const [record,packet,log,root,keys]=a;if(!keys)return 2;const r=verifier.verify(read(record),{packet:read(packet),controlLog:read(log),rootPublicKey:fs.readFileSync(path.resolve(root),'utf8'),publicKeys:read(keys)});process.stdout.write(JSON.stringify(r)+'\n');return r.exitCode;}
  process.stderr.write('usage: node tools/release/revocation-aware-chain.cjs build <packet.json> <control-log.json> <root-public.pem> <artifact-public-keys.json> <root-private.pem> <record.json> [iso-timestamp] | verify <record.json> <packet.json> <control-log.json> <root-public.pem> <artifact-public-keys.json>\n');return 2;
 }catch(e){process.stderr.write('revocation-aware-chain-invalid: '+e.message+'\n');return 2;}
}
if(require.main===module)process.exitCode=main(process.argv.slice(2));
module.exports={main};
