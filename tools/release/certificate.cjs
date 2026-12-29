#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path');
const {evaluate}=require('../../src/core/cutover-certificate.js');
function readInput(file){return file&&file!=='-'?fs.readFileSync(path.resolve(file),'utf8'):fs.readFileSync(0,'utf8');}
function main(argv){const [inputFile='-',publicKeyFile=process.env.CUTOVER_CERTIFICATE_PUBLIC_KEY]=argv;if(!publicKeyFile){process.stderr.write('public key required (argument or CUTOVER_CERTIFICATE_PUBLIC_KEY)\n');return 2;}let certificate,publicKey;try{certificate=JSON.parse(readInput(inputFile));publicKey=fs.readFileSync(path.resolve(publicKeyFile),'utf8');}catch(error){process.stderr.write('invalid input: '+error.message+'\n');return 2;}const outcome=evaluate(certificate,{publicKey});process.stdout.write(JSON.stringify(outcome)+'\n');return outcome.exitCode;}
if(require.main===module)process.exitCode=main(process.argv.slice(2));
module.exports={main};
