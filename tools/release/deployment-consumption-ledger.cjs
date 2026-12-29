'use strict';
const fs=require('node:fs'),path=require('node:path');
const ledger=require('../../src/core/deployment-consumption-ledger.js');
function read(file){return JSON.parse(fs.readFileSync(path.resolve(file),'utf8'));}
function main(argv){
  try{
    const [command,...args]=argv;
    if(command==='build'){
      const [inputFile,privateKeyFile,outputFile]=args;if(!outputFile)return 2;
      const input=read(inputFile),record=ledger.build(input,fs.readFileSync(path.resolve(privateKeyFile),'utf8'));
      fs.writeFileSync(path.resolve(outputFile),JSON.stringify(record,null,2)+'\n',{flag:'wx',mode:0o600});
      process.stdout.write(JSON.stringify({decision:'accept',entryCount:record.entryCount,headHash:record.headHash})+'\n');return 0;
    }
    if(command==='verify'){
      const [ledgerFile,publicKeyFile,repositoryFile]=args;if(!repositoryFile)return 2;
      const expected=read(repositoryFile),result=ledger.verify(read(ledgerFile),{
        publicKey:fs.readFileSync(path.resolve(publicKeyFile),'utf8'),expectedRepository:expected.repository,
        ...(expected.now===undefined?{}:{now:expected.now})});
      process.stdout.write(JSON.stringify(result)+'\n');return result.exitCode;
    }
    process.stderr.write('usage: node tools/release/deployment-consumption-ledger.cjs build <events.json> <private.pem> <ledger.json> | verify <ledger.json> <public.pem> <expected-repository.json>\n');return 2;
  }catch(e){process.stderr.write('deployment-consumption-ledger-invalid: '+(e.code||e.message)+'\n');return 2;}
}
if(require.main===module)process.exitCode=main(process.argv.slice(2));
module.exports={main};
