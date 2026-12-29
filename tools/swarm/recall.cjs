#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path');
const{verify}=require('../../src/core/archive-recall.js');
function main(argv){const[proofFile='-',indexFile,publicKeyFile=process.env.ARCHIVE_RECALL_PUBLIC_KEY,coldKeyFile=process.env.COLD_STORAGE_PUBLIC_KEY||publicKeyFile]=argv;if(!indexFile||!publicKeyFile||!coldKeyFile){process.stderr.write('proof, cold-storage index, and public keys required\\n');return 2;}try{const read=f=>JSON.parse(f==='-'?fs.readFileSync(0,'utf8'):fs.readFileSync(path.resolve(f),'utf8'));const proof=read(proofFile),coldStorageIndex=read(indexFile),publicKey=fs.readFileSync(path.resolve(publicKeyFile),'utf8'),coldStoragePublicKey=fs.readFileSync(path.resolve(coldKeyFile),'utf8');const result=verify(proof,{coldStorageIndex,publicKey,coldStoragePublicKey});process.stdout.write(JSON.stringify(result)+'\\n');return result.exitCode;}catch(e){process.stderr.write('invalid archive recall input: '+e.message+'\\n');return 2;}}
if(require.main===module)process.exitCode=main(process.argv.slice(2));
module.exports={main};
