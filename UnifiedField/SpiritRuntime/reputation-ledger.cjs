'use strict';
class ReputationLedger{
 constructor({verifyReceipt,alpha=.2,quarantineBelow=.4,initial=.7}={}){if(typeof verifyReceipt!=='function')throw new TypeError('SIGNED_RECEIPT_VERIFIER_REQUIRED');if(!(alpha>0&&alpha<=1))throw new TypeError('EWMA_ALPHA_INVALID');this.verifyReceipt=verifyReceipt;this.alpha=alpha;this.quarantineBelow=quarantineBelow;this.initial=initial;this.entries=new Map();}
 score(id){return this.entries.get(id)?.score??this.initial;}
 record(receipt){if(!receipt||typeof receipt.dotId!=='string'||typeof receipt.outcome!=='number'||receipt.outcome<0||receipt.outcome>1||!this.verifyReceipt(receipt))throw new Error('AUDIT_RECEIPT_INVALID');const prior=this.score(receipt.dotId),score=this.alpha*receipt.outcome+(1-this.alpha)*prior;const e={score,quarantined:score<this.quarantineBelow,samples:(this.entries.get(receipt.dotId)?.samples||0)+1};this.entries.set(receipt.dotId,e);return{dotId:receipt.dotId,...e};}
 snapshot(){return Object.fromEntries([...this.entries].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,{...v}]));}
}
module.exports={ReputationLedger};
