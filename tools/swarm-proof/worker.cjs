'use strict';
const crypto=require('node:crypto');
process.on('message',msg=>{if(!msg||msg.type!=='run')return;const receipts=[];for(const dot of msg.dots)receipts.push({dotId:dot.id,worker:msg.worker,valueHash:crypto.createHash('sha256').update(String(dot.value)).digest('hex')});process.send({type:'complete',worker:msg.worker,receipts});});
process.send({type:'ready'});
