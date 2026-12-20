'use strict';
const net=require('node:net');
function validateServiceIntake(input){
 if(!input||typeof input!=='object'||Array.isArray(input))throw new TypeError('intake must be an object');
 const businessName=String(input.businessName||'').trim(),contact=String(input.contact||'').trim();
 if(!businessName||businessName.length>160)throw new TypeError('businessName is required (max 160 characters)');
 if(!contact||contact.length>240)throw new TypeError('contact is required (max 240 characters)');
 if(input.scope!=='public_page_review')throw new TypeError('only public_page_review is supported by this tool');
 if(typeof input.authorization!=='boolean')throw new TypeError('authorization must be an explicit boolean');
 let u;try{u=new URL(String(input.url||''));}catch{throw new TypeError('url must be an absolute HTTP(S) URL');}
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.hash)throw new TypeError('url must be credential-free HTTP(S) without a fragment');
 if(u.protocol!=='https:')throw new TypeError('public review intake requires HTTPS');
 if(net.isIP(u.hostname)||u.hostname==='localhost'||u.hostname.endsWith('.local')||u.hostname.endsWith('.localhost'))throw new TypeError('url must use a public DNS hostname');
 return {valid:true,scope:'public_page_review',businessName,url:u.toString(),contact,authorization:input.authorization,networkAccess:false,activeTesting:false};
}
function recordPaymentStatus(input){
 if(!input||typeof input!=='object'||Array.isArray(input))throw new TypeError('payment record must be an object');
 const jobId=String(input.jobId||'').trim(),status=String(input.status||'').toLowerCase(),gross=Number(input.gross),fee=Number(input.fee),currency=input.currency||'USD';
 if(!/^[A-Za-z0-9._-]{3,100}$/.test(jobId))throw new TypeError('jobId must be 3-100 safe identifier characters');
 if(!['pending','cleared','held','refunded','disputed'].includes(status))throw new TypeError('status must be pending, cleared, held, refunded, or disputed');
 if(!Number.isFinite(gross)||gross<0)throw new TypeError('gross must be a finite non-negative number');
 if(!Number.isFinite(fee)||fee<0||fee>gross)throw new TypeError('fee must be finite, non-negative, and no greater than gross');
 if(currency!=='USD')throw new TypeError('currency must be USD');
 return {jobId,status,gross,fee,estimatedNet:Math.round((gross-fee)*100)/100,currency,provider:'manual-entry',verifiedByProvider:false,clearedFundsClaim:status==='cleared'?'operator_asserted_not_independently_verified':'none'};
}
module.exports={validateServiceIntake,recordPaymentStatus};
