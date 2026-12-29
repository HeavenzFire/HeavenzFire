'use strict';
const fs=require('node:fs');
const path=require('node:path');
const rotation=require('../../src/core/root-rotation.js');
function read(file){return JSON.parse(fs.readFileSync(path.resolve(file),'utf8'));}
function write(file,value){fs.writeFileSync(path.resolve(file),JSON.stringify(value,null,2)+'\n',{flag:'wx'});}
function main(argv){
  const [command,...args]=argv;
  try{
    if(command==='build'){
      const [stateFile,nextRootHash,commitSha,privateKeyFile,outputFile,decision='accept',timestamp]=args;
      if(!outputFile)return 2;
      const record=rotation.build({previousState:read(stateFile),nextRootHash,commitSha,decision,...(timestamp?{timestamp}:{})},fs.readFileSync(path.resolve(privateKeyFile),'utf8'));
      write(outputFile,record);
      process.stdout.write(JSON.stringify({decision:record.decision,rotationId:record.rotationId,sequence:record.sequence})+'\n');
      return record.decision==='accept'?0:1;
    }
    if(command==='verify'){
      const [recordFile,stateFile,publicKeyFile]=args;
      if(!publicKeyFile)return 2;
      const outcome=rotation.verify(read(recordFile),read(stateFile),fs.readFileSync(path.resolve(publicKeyFile),'utf8'));
      process.stdout.write(JSON.stringify(outcome)+'\n');
      return outcome.exitCode;
    }
    process.stderr.write('usage: node tools/release/root-rotation.cjs build <trusted-state.json> <next-root-sha256> <commit-sha> <private.pem> <output.json> [accept|hold] [iso-timestamp] | verify <rotation.json> <trusted-state.json> <public.pem>\n');
    return 2;
  }catch(error){process.stderr.write('root-rotation-invalid: '+error.message+'\n');return 2;}
}
if(require.main===module)process.exitCode=main(process.argv.slice(2));
module.exports={main};
