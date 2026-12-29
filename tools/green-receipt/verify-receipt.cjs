'use strict';
const crypto=require('node:crypto'),fs=require('node:fs');
const [receiptPath,publicPath]=process.argv.slice(2);
if(!receiptPath||!publicPath)throw new Error('Usage: node verify-receipt.cjs <receipt.json> <receipt-public.pem>');
const receipt=JSON.parse(fs.readFileSync(receiptPath,'utf8')),publicKey=fs.readFileSync(publicPath,'utf8');
function stable(v){if(Array.isArray(v))return '['+v.map(stable).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';return JSON.stringify(v);}
const bytes=Buffer.from(stable(receipt.payload)),sig=Buffer.from(receipt.signature,'base64');
const verified=receipt.algorithm==='Ed25519'&&crypto.verify(null,bytes,publicKey,sig),altered=Buffer.from(bytes);altered[altered.length-1]^=1;
const tamperRejected=!crypto.verify(null,altered,publicKey,sig);
if(!verified||!tamperRejected)process.exit(1);
process.stdout.write(JSON.stringify({verified,tamperRejected,commit:receipt.payload.commit,tree:receipt.payload.tree})+'\n');
