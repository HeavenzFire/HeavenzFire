'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),proof=JSON.parse(fs.readFileSync(process.argv[2]||'artifacts/swarm-proof/swarm-proof.json','utf8'));
const {signature,publicKey,signatureVerified,...payload}=proof,ok=crypto.verify(null,Buffer.from(JSON.stringify(payload)),publicKey,Buffer.from(signature,'base64'));
if(!ok||signatureVerified!==true||payload.completedWorkers!==64||payload.completedDots!==10000||payload.uniqueReceipts!==10000||payload.duplicateReceipts!==0||payload.errors!==0)process.exit(1);
process.stdout.write('SIGNED_SWARM_PROOF_VALID\n');
